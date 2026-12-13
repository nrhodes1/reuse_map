import { useEffect, useRef } from 'react';
import { Viewer, type StyleSpec } from '../lib/viewer';
import type { LoadedModel } from '../lib/ifc';

interface Props {
  model: LoadedModel | null;
  style: StyleSpec;
  cut: number | null;
  onPick: (id: number | null) => void;
  onReady: (v: Viewer | null) => void;
}

export default function Viewer3D({ model, style, cut, onPick, onReady }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const v = useRef<Viewer | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    const viewer = new Viewer(el.current!);
    viewer.onPick = (id) => pick.current(id);
    v.current = viewer;
    onReady(viewer);
    return () => {
      onReady(null);
      viewer.dispose();
      v.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (model) {
      v.current!.load(model);
      v.current!.setStyle(style);
    } else v.current!.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  useEffect(() => {
    v.current!.setStyle(style);
  }, [style]);

  useEffect(() => {
    v.current!.setCut(cut);
  }, [cut, model]);

  return <div ref={el} className="viewer" />;
}
