"""
Generates the demo IFC models in public/demo/.

The models mimic what Revit's IFC exporter produces when assemblies are split
into Parts ("Export parts as building elements"): each wall / roof / floor
layer is an IfcBuildingElementPart aggregated under its host, with its own
IfcMaterial. Reused materials carry the reuse ID at the start of the
material name (e.g. "RU-004 Reclaimed Cedar Siding") and in a material
property set (Pset_ReuseProvenance.ReuseID).

    python3 scripts/make_demo_ifc.py
"""
import math
import os

import numpy as np
import ifcopenshell
import ifcopenshell.api as api
import ifcopenshell.guid

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "demo")


class Model:
    def __init__(self, project_name, site_name, building_name, lat, lng):
        f = self.f = ifcopenshell.file(schema="IFC4")
        self.project = api.run("root.create_entity", f, ifc_class="IfcProject", name=project_name)
        lu = api.run("unit.add_si_unit", f, unit_type="LENGTHUNIT")
        au = api.run("unit.add_si_unit", f, unit_type="AREAUNIT")
        vu = api.run("unit.add_si_unit", f, unit_type="VOLUMEUNIT")
        api.run("unit.assign_unit", f, units=[lu, au, vu])
        model = api.run("context.add_context", f, context_type="Model")
        self.body = api.run(
            "context.add_context", f, context_type="Model", context_identifier="Body",
            target_view="MODEL_VIEW", parent=model,
        )
        self.site = api.run("root.create_entity", f, ifc_class="IfcSite", name=site_name)
        self.site.RefLatitude = dms(lat)
        self.site.RefLongitude = dms(lng)
        self.building = api.run("root.create_entity", f, ifc_class="IfcBuilding", name=building_name)
        api.run("aggregate.assign_object", f, products=[self.site], relating_object=self.project)
        api.run("aggregate.assign_object", f, products=[self.building], relating_object=self.site)
        for p in (self.site, self.building):
            api.run("geometry.edit_object_placement", f, product=p)
        self.storeys = {}
        self.materials = {}

    # ---- spatial -------------------------------------------------------
    def storey(self, name, elev):
        s = api.run("root.create_entity", self.f, ifc_class="IfcBuildingStorey", name=name)
        s.Elevation = elev
        api.run("aggregate.assign_object", self.f, products=[s], relating_object=self.building)
        api.run("geometry.edit_object_placement", self.f, product=s, matrix=translate(0, 0, elev))
        self.storeys[name] = (s, elev)
        return s

    # ---- materials -----------------------------------------------------
    def mat(self, name, category="", reuse_id=None):
        if name in self.materials:
            return self.materials[name]
        m = api.run("material.add_material", self.f, name=name, category=category or None)
        if reuse_id:
            pset = api.run("pset.add_pset", self.f, product=m, name="Pset_ReuseProvenance")
            api.run("pset.edit_pset", self.f, pset=pset, properties={"ReuseID": reuse_id})
        self.materials[name] = m
        return m

    # ---- geometry helpers ----------------------------------------------
    def _place(self, el, matrix):
        api.run("geometry.edit_object_placement", self.f, product=el, matrix=matrix)

    def _rep(self, el, items):
        rep = self.f.createIfcShapeRepresentation(self.body, "Body", "SweptSolid", items)
        api.run("geometry.assign_representation", self.f, product=el, representation=rep)

    def poly_solid(self, pts2d, z0, depth):
        f = self.f
        pts = [f.createIfcCartesianPoint((float(x), float(y))) for x, y in pts2d]
        pts.append(pts[0])
        prof = f.createIfcArbitraryClosedProfileDef("AREA", None, f.createIfcPolyline(pts))
        pos = f.createIfcAxis2Placement3D(f.createIfcCartesianPoint((0.0, 0.0, float(z0))), None, None)
        return f.createIfcExtrudedAreaSolid(prof, pos, f.createIfcDirection((0.0, 0.0, 1.0)), float(depth))

    def rect_solid(self, x0, y0, x1, y1, z0, depth):
        return self.poly_solid([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, depth)

    def element(self, cls, name, storey, matrix, items, material, predefined=None, container=True):
        el = api.run("root.create_entity", self.f, ifc_class=cls, name=name, predefined_type=predefined)
        if container:
            api.run("spatial.assign_container", self.f, products=[el], relating_structure=self.storeys[storey][0])
        self._place(el, matrix)
        self._rep(el, items)
        if material is not None:
            api.run("material.assign_material", self.f, products=[el], type="IfcMaterial", material=material)
        return el

    def box(self, cls, name, storey, x0, y0, z0, x1, y1, z1, material, predefined=None):
        """Axis-aligned box; z is relative to the storey elevation."""
        return self.element(
            cls, name, storey, translate(x0, y0, z0 + self.storeys[storey][1]),
            [self.rect_solid(0, 0, x1 - x0, y1 - y0, 0, z1 - z0)], material, predefined,
        )

    # ---- layered wall split into parts ---------------------------------
    def wall(self, name, storey, start, end, height, layers, openings=(), gable=None):
        """
        start/end: (x, y) of the wall's OUTER face, running counter-clockwise
        around the building, so the outward normal is u x up.
        layers: [(thickness, material, part_name)] from outside to inside.
        openings: [(u0, v0, u1, v1)] in wall-local coordinates.
        gable: apex height above `height` at the wall's mid-length, or None.
        """
        f = self.f
        sx, sy = start
        ex, ey = end
        L = math.hypot(ex - sx, ey - sy)
        ux, uy = (ex - sx) / L, (ey - sy) / L
        # local axes: X = along wall, Y = world up, Z = outward normal
        X = np.array([ux, uy, 0.0])
        Y = np.array([0.0, 0.0, 1.0])
        Z = np.cross(X, Y)
        M = np.eye(4)
        M[:3, 0], M[:3, 1], M[:3, 2] = X, Y, Z
        M[:3, 3] = [sx, sy, self.storeys[storey][1]]

        wall = api.run("root.create_entity", f, ifc_class="IfcWall", name=name, predefined_type="SOLIDWALL")
        api.run("spatial.assign_container", f, products=[wall], relating_structure=self.storeys[storey][0])
        self._place(wall, M)
        lset = api.run("material.add_material_set", f, name=name, set_type="IfcMaterialLayerSet")
        for t, m, _ in layers:
            layer = api.run("material.add_layer", f, layer_set=lset, material=m)
            api.run("material.edit_layer", f, layer=layer, attributes={"LayerThickness": t})
        api.run("material.assign_material", f, products=[wall], type="IfcMaterialLayerSet", material=lset)

        rects = partition_rect(L, height, openings)
        d = 0.0
        parts = []
        for t, m, pname in layers:
            items = [self.rect_solid(a, b, c, e, -(d + t), t) for a, b, c, e in rects]
            if gable:
                items.append(self.poly_solid([(0, height), (L, height), (L / 2, height + gable)], -(d + t), t))
            part = api.run("root.create_entity", f, ifc_class="IfcBuildingElementPart", name=f"{name} · {pname}")
            self._place(part, M)
            self._rep(part, items)
            api.run("material.assign_material", f, products=[part], type="IfcMaterial", material=m)
            parts.append(part)
            d += t
        api.run("aggregate.assign_object", f, products=parts, relating_object=wall)
        return wall, M

    def window(self, name, storey, wall_M, u0, v0, u1, v1, depth_from_out, material, cls="IfcWindow"):
        """Frame + glazing inside an opening of a wall placed with wall_M."""
        el = api.run("root.create_entity", self.f, ifc_class=cls, name=name)
        api.run("spatial.assign_container", self.f, products=[el], relating_structure=self.storeys[storey][0])
        M = wall_M.copy()
        M[:3, 3] = wall_M[:3, 3] + wall_M[:3, 0] * u0 + wall_M[:3, 1] * v0
        self._place(el, M)
        w, h = u1 - u0, v1 - v0
        fr = 0.07
        z0 = -(depth_from_out + 0.12)
        items = [
            self.rect_solid(0, 0, w, fr, z0, 0.12),
            self.rect_solid(0, h - fr, w, h, z0, 0.12),
            self.rect_solid(0, fr, fr, h - fr, z0, 0.12),
            self.rect_solid(w - fr, fr, w, h - fr, z0, 0.12),
        ]
        if cls == "IfcWindow":
            items.append(self.rect_solid(fr, fr, w - fr, h - fr, z0 + 0.05, 0.02))
            if w > 1.0:  # mullion
                items.append(self.rect_solid(w / 2 - 0.03, fr, w / 2 + 0.03, h - fr, z0, 0.12))
        else:
            leaves = 2 if w > 1.3 else 1
            lw = (w - 2 * fr) / leaves
            for i in range(leaves):
                items.append(self.rect_solid(fr + i * lw + 0.005, 0, fr + (i + 1) * lw - 0.005, h - fr, z0 + 0.03, 0.05))
        self._rep(el, items)
        api.run("material.assign_material", self.f, products=[el], type="IfcMaterial", material=material)
        return el

    def write(self, path):
        self.f.write(path)
        print("wrote", path)


def dms(dd):
    sign = -1 if dd < 0 else 1
    dd = abs(dd)
    d = int(dd)
    m = int((dd - d) * 60)
    s = int((dd - d - m / 60) * 3600)
    micro = int(round(((dd - d - m / 60) * 3600 - s) * 1e6))
    return [sign * d, sign * m, sign * s, sign * micro]


def translate(x, y, z):
    M = np.eye(4)
    M[:3, 3] = [x, y, z]
    return M


def partition_rect(L, H, openings):
    """Split a wall rectangle into solid rectangles around openings."""
    us = sorted({0.0, L, *[o[0] for o in openings], *[o[2] for o in openings]})
    rects = []
    for a, b in zip(us, us[1:]):
        mid = (a + b) / 2
        holes = sorted([(o[1], o[3]) for o in openings if o[0] <= mid <= o[2]])
        v = 0.0
        for h0, h1 in holes:
            if h0 > v + 1e-6:
                rects.append((a, v, b, h0))
            v = max(v, h1)
        if v < H - 1e-6:
            rects.append((a, v, b, H))
    return rects


# ======================================================================
# Fern Hill Hall: two-storey heavy-timber community hall, Portland OR
# ======================================================================
def fern_hill():
    m = Model("Fern Hill Hall", "Fern Hill Site", "Fern Hill Hall", 45.5562, -122.6403)
    m.storey("Level 1", 0.0)
    m.storey("Level 2", 3.6)
    m.storey("Roof", 7.0)

    # --- materials ------------------------------------------------------
    posts = m.mat("RU-001 Reclaimed Douglas Fir Timber 12x12", "wood", "RU-001")
    beams = m.mat("RU-002 Reclaimed Douglas Fir Timber 6x14", "wood", "RU-002")
    maple = m.mat("RU-003 Reclaimed Maple Gym Flooring", "wood", "RU-003")
    cedar = m.mat("RU-004 Reclaimed Western Red Cedar Siding", "wood", "RU-004")
    rwin = m.mat("RU-005 Reclaimed Aluminum-Clad Window", "glass", "RU-005")
    rentry = m.mat("RU-006 Reclaimed Fir Entry Door", "wood", "RU-006")
    rdoor = m.mat("RU-007 Reclaimed Solid-Core Door", "wood", "RU-007")
    brick = m.mat("RU-008 Reclaimed Common Brick", "brick", "RU-008")

    concrete = m.mat("Concrete, Cast-in-Place", "concrete")
    clt = m.mat("CLT Panel 5-ply", "wood")
    glulam = m.mat("Glulam, Douglas Fir", "wood")
    fiber = m.mat("Fiber Cement Panel", "cladding")
    sheath = m.mat("Plywood Sheathing", "wood")
    studs = m.mat("Wood Stud 2x6 with Mineral Wool", "wood")
    gyp = m.mat("Gypsum Board", "gypsum")
    metal = m.mat("Standing Seam Metal Roofing", "metal")
    roofins = m.mat("Rigid Insulation", "insulation")
    deck = m.mat("Wood Decking 2x6", "wood")
    win = m.mat("Wood Window, Double Glazed", "glass")
    door = m.mat("Wood Door, Painted", "wood")
    stairm = m.mat("Glulam Stair", "wood")

    W, D, EAVE, RIDGE = 18.0, 10.0, 7.0, 2.0
    T = 0.215
    clad_r = [(0.03, cedar, "Cedar Siding"), (0.02, sheath, "Sheathing"), (0.15, studs, "Studs + Insulation"), (0.015, gyp, "Gypsum")]
    clad_n = [(0.03, fiber, "Fiber Cement"), (0.02, sheath, "Sheathing"), (0.15, studs, "Studs + Insulation"), (0.015, gyp, "Gypsum")]

    # --- foundation + floors ---------------------------------------------
    m.box("IfcSlab", "Slab on Grade", "Level 1", 0, 0, -0.25, W, D, -0.02, concrete, "BASESLAB")
    m.box("IfcCovering", "Hall Floor", "Level 1", 12.0, T, -0.02, W - T, D - T, 0.0, maple, "FLOORING")
    m.box("IfcCovering", "Front Floor", "Level 1", T, T, -0.02, 12.0, D - T, 0.0, concrete, "FLOORING")
    m.box("IfcSlab", "Level 2 Floor", "Level 2", T, T, -0.175, 12.0, D - T, 0.0, clt, "FLOOR")

    # --- timber frame ----------------------------------------------------
    xs = [0.4, 6.0, 12.0, 17.6]
    ys = [0.4, 5.0, 9.6]
    s = 0.15  # half post size
    for i, x in enumerate(xs):
        for j, y in enumerate(ys):
            tag = f"{'ABCD'[i]}{j + 1}"
            m.box("IfcColumn", f"Post {tag} L1", "Level 1", x - s, y - s, 0, x + s, y + s, 3.6 - 0.175, posts)
            m.box("IfcColumn", f"Post {tag} L2", "Level 2", x - s, y - s, 0, x + s, y + s, EAVE - 3.6 - 0.35, posts)
    for i, x in enumerate(xs[:3]):
        m.box("IfcBeam", f"Floor Beam {'ABC'[i]}", "Level 2", x - 0.1, 0.25, -0.525, x + 0.1, D - 0.25, -0.175, beams)
    for i, x in enumerate(xs):
        m.box("IfcBeam", f"Tie Beam {'ABCD'[i]}", "Roof", x - 0.1, 0.25, -0.35, x + 0.1, D - 0.25, 0.0, beams)
        m.box("IfcColumn", f"King Post {'ABCD'[i]}", "Roof", x - s, D / 2 - s, 0, x + s, D / 2 + s, RIDGE - 0.35, posts)
    m.box("IfcBeam", "Ridge Beam", "Roof", 0.25, D / 2 - 0.1, RIDGE - 0.35, W - 0.25, D / 2 + 0.1, RIDGE - 0.05, glulam)

    # --- stair -------------------------------------------------------------
    st = api.run("root.create_entity", m.f, ifc_class="IfcStair", name="Stair")
    api.run("spatial.assign_container", m.f, products=[st], relating_structure=m.storeys["Level 1"][0])
    m._place(st, translate(1.0, 6.0, 0))
    n, rise, run = 20, 3.6 / 20, 0.26
    m._rep(st, [m.rect_solid(0, k * run, 1.1, k * run + run, k * rise, rise) for k in range(n - 6)]
           + [m.rect_solid(0, (n - 6) * run, 1.1, (n - 6) * run + 1.0, (n - 6) * rise, rise)])
    api.run("material.assign_material", m.f, products=[st], type="IfcMaterial", material=stairm)

    # --- exterior walls (counter-clockwise, outer faces) -------------------
    sw = dict(l1=(0.9, 2.4), l2=(4.4, 6.0), hall=(0.6, 3.0), hall_hi=(4.0, 6.2))
    south_open = {
        "rw": [(1.8, *sw["l2"], 3.0), (3.6, *sw["l2"], 4.8), (7.2, *sw["l2"], 8.4), (9.6, *sw["l2"], 10.8)],
        "w": [(1.8, *sw["l1"], 3.0), (3.6, *sw["l1"], 4.8), (13.0, *sw["hall"], 14.5), (15.2, *sw["hall"], 16.7),
              (13.0, *sw["hall_hi"], 14.5), (15.2, *sw["hall_hi"], 16.7)],
        "entry": [(8.5, 0.0, 10.3, 2.7)],
    }
    north_open = {
        "w": [(1.3, *sw["hall"], 2.8), (3.5, *sw["hall"], 5.0), (1.3, *sw["hall_hi"], 2.8), (3.5, *sw["hall_hi"], 5.0),
              (7.2, *sw["l1"], 8.4), (9.6, *sw["l1"], 10.8), (13.8, *sw["l2"], 15.0)],
        "d": [(11.6, 0.0, 12.6, 2.2)],
    }
    ew_len = D - 2 * T
    east_open = {"w": [(2.0, *sw["hall"], 3.5), (6.07, *sw["hall"], 7.57)]}
    west_open = {"rw": [(2.0, *sw["l1"], 3.2), (6.37, *sw["l1"], 7.57)], "w": [(4.18, *sw["l2"], 5.38)]}

    def norm(o):
        u0, v0, v1, u1 = o  # windows are written (u0, sill, head, u1)
        return (u0, v0, u1, v1)

    def all_open(d):
        res = []
        for k, lst in d.items():
            for o in lst:
                res.append((k, (o[0], o[1], o[2], o[3]) if k in ("entry", "d") else norm(o)))
        return res

    walls = [
        ("Ext Wall South", (0, 0), (W, 0), clad_r, all_open(south_open), None),
        ("Ext Wall East", (W, T), (W, D - T), clad_r, all_open(east_open), RIDGE),
        ("Ext Wall North", (W, D), (0, D), clad_n, all_open(north_open), None),
        ("Ext Wall West", (0, D - T), (0, T), clad_n, all_open(west_open), RIDGE),
    ]
    wcount = dcount = 0
    for name, a, b, layers, opens, gable in walls:
        _, M = m.wall(name, "Level 1", a, b, EAVE, layers, [o for _, o in opens], gable)
        for kind, (u0, v0, u1, v1) in opens:
            lvl = "Level 2" if v0 >= 3.6 else "Level 1"
            if kind in ("w", "rw"):
                wcount += 1
                m.window(f"Window {wcount:02d}", lvl, M, u0, v0, u1, v1, 0.06, rwin if kind == "rw" else win)
            else:
                dcount += 1
                m.window(f"Door {dcount:02d}", lvl, M, u0, v0, u1, v1, 0.06,
                         rentry if kind == "entry" else door, cls="IfcDoor")

    # --- brick feature wall between front rooms and hall --------------------
    bx = 12.0 + 0.15
    bw, bM = m.wall("Brick Wall", "Level 1", (bx + 0.23, T), (bx + 0.23, D - T), 3.6 - 0.525,
                    [(0.23, brick, "Brick")], [(1.6, 0, 2.6, 2.2), (6.97, 0, 7.97, 2.2)])
    for k, u in enumerate((1.6, 6.97)):
        dcount += 1
        m.window(f"Door {dcount:02d}", "Level 1", bM, u, 0, u + 1.0, 2.2, 0.06, rdoor, cls="IfcDoor")

    # --- roof (two pitches, split into parts) ------------------------------
    pitch = math.atan2(RIDGE, D / 2)
    slope_len = math.hypot(RIDGE, D / 2) + 0.45
    roof = api.run("root.create_entity", m.f, ifc_class="IfcRoof", name="Roof", predefined_type="GABLE_ROOF")
    api.run("spatial.assign_container", m.f, products=[roof], relating_structure=m.storeys["Roof"][0])
    m._place(roof, translate(0, 0, EAVE))
    rset = api.run("material.add_material_set", m.f, name="Roof", set_type="IfcMaterialLayerSet")
    rlayers = [(0.04, metal, "Metal Roofing"), (0.15, roofins, "Insulation"), (0.05, deck, "Decking")]
    for t, mat_, _ in rlayers:
        layer = api.run("material.add_layer", m.f, layer_set=rset, material=mat_)
        api.run("material.edit_layer", m.f, layer=layer, attributes={"LayerThickness": t})
    api.run("material.assign_material", m.f, products=[roof], type="IfcMaterialLayerSet", material=rset)
    rparts = []
    for side, (y0, sgn) in {"South": (0.0, 1), "North": (D, -1)}.items():
        # local: X along building, Y up the slope, Z normal (outward/up)
        X = np.array([1.0, 0, 0])
        Yv = np.array([0, sgn * math.cos(pitch), math.sin(pitch)])
        Zv = np.cross(X, Yv)
        M = np.eye(4)
        M[:3, 0], M[:3, 1], M[:3, 2] = X, Yv, Zv
        start = np.array([-0.4, y0, EAVE]) - Yv * 0.45
        M[:3, 3] = start
        d = 0.0
        for t, mat_, pname in rlayers:
            # z is the slope-normal; keep the layer stack above the wall top
            zoff = 0.25 - d - t
            if sgn < 0:
                zoff = -(0.25 - d)
            part = api.run("root.create_entity", m.f, ifc_class="IfcBuildingElementPart", name=f"Roof {side} · {pname}")
            m._place(part, M)
            m._rep(part, [m.rect_solid(0, 0, W + 0.8, slope_len, zoff, t)])
            api.run("material.assign_material", m.f, products=[part], type="IfcMaterial", material=mat_)
            rparts.append(part)
            d += t
    api.run("aggregate.assign_object", m.f, products=rparts, relating_object=roof)

    m.write(os.path.join(OUT, "fern-hill-hall.ifc"))


# ======================================================================
# Ash Street Studio: small single-storey studio, Portland OR
# ======================================================================
def ash_street():
    m = Model("Ash Street Studio", "Ash Street Site", "Ash Street Studio", 45.5225, -122.6650)
    m.storey("Level 1", 0.0)
    m.storey("Roof", 3.4)

    brick = m.mat("RU-101 Reclaimed Common Brick", "brick", "RU-101")
    glulam_r = m.mat("RU-102 Reclaimed Glulam Beam", "wood", "RU-102")
    sink = m.mat("RU-103 Reclaimed Fir Flooring", "wood", "RU-103")
    concrete = m.mat("Concrete, Cast-in-Place", "concrete")
    sheath = m.mat("Plywood Sheathing", "wood")
    studs = m.mat("Wood Stud 2x6 with Mineral Wool", "wood")
    gyp = m.mat("Gypsum Board", "gypsum")
    metal = m.mat("Metal Panel Cladding", "metal")
    roofm = m.mat("EPDM Roof Membrane", "membrane")
    deck = m.mat("CLT Roof Panel", "wood")
    win = m.mat("Aluminum Storefront", "glass")

    W, D, H = 9.0, 6.0, 3.4
    T = 0.215
    m.box("IfcSlab", "Slab on Grade", "Level 1", 0, 0, -0.25, W, D, -0.02, concrete, "BASESLAB")
    m.box("IfcCovering", "Floor", "Level 1", T, T, -0.02, W - T, D - T, 0.0, sink, "FLOORING")

    brick_l = [(0.10, brick, "Brick Veneer"), (0.02, sheath, "Sheathing"), (0.10, studs, "Studs + Insulation"), (0.015, gyp, "Gypsum")]
    metal_l = [(0.03, metal, "Metal Panel"), (0.02, sheath, "Sheathing"), (0.15, studs, "Studs + Insulation"), (0.015, gyp, "Gypsum")]
    _, M = m.wall("Ext Wall South", "Level 1", (0, 0), (W, 0), H, brick_l, [(1.0, 0.0, 7.6, 2.8)])
    m.window("Storefront", "Level 1", M, 1.0, 0.0, 7.6, 2.8, 0.05, win)
    m.wall("Ext Wall East", "Level 1", (W, T), (W, D - T), H, metal_l)
    _, M = m.wall("Ext Wall North", "Level 1", (W, D), (0, D), H, metal_l, [(2.0, 0.9, 7.0, 2.4)])
    m.window("Clerestory", "Level 1", M, 2.0, 0.9, 7.0, 2.4, 0.05, win)
    m.wall("Ext Wall West", "Level 1", (0, D - T), (0, T), H, brick_l)
    for i, x in enumerate((3.0, 6.0)):
        m.box("IfcBeam", f"Roof Beam {i + 1}", "Roof", x - 0.1, 0.1, -0.45, x + 0.1, D - 0.1, -0.05, glulam_r)
    m.box("IfcRoof", "Roof", "Roof", -0.2, -0.2, -0.05, W + 0.2, D + 0.2, 0.15, deck)
    m.box("IfcCovering", "Roof Membrane", "Roof", -0.2, -0.2, 0.15, W + 0.2, D + 0.2, 0.17, roofm, "ROOFING")
    m.write(os.path.join(OUT, "ash-street-studio.ifc"))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    fern_hill()
    ash_street()
