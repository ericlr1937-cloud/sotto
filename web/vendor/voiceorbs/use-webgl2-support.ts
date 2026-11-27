import { useSyncExternalStore } from 'react';

let supported: boolean | undefined;

function detectWebGL2() {
  if (supported !== undefined) return supported;
  try {
    const gl = document.createElement('canvas').getContext('webgl2', {
      alpha: true,
      antialias: false,
      powerPreference: 'low-power',
      failIfMajorPerformanceCaveat: true,
    });
    supported = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    supported = false;
  }
  return supported;
}

const subscribe = () => () => {};
const getServerSnapshot = () => null;

export function useWebGLSupport() {
  return useSyncExternalStore(subscribe, detectWebGL2, getServerSnapshot);
}
