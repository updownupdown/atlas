import { useEffect, useState } from 'react';
import { loadData, loadShapes, type AtlasData, type Shapes } from './atlas';

let dataV: AtlasData | null = null;
let shapesV: Shapes | null = null;

export function useData() {
  const [d, setD] = useState(dataV);
  useEffect(() => {
    if (!d) loadData().then((x) => setD((dataV = x)));
  }, []);
  return d;
}

export function useShapes() {
  const [s, setS] = useState(shapesV);
  useEffect(() => {
    if (!s) loadShapes().then((x) => setS((shapesV = x)));
  }, []);
  return s;
}

export const getDataSync = () => dataV;
export const getShapesSync = () => shapesV;
