import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { AuraField } from './upstream/orbe/aura-field/aura-field';
import { GalaxyOrb } from './upstream/orbe/galaxy-orb/galaxy-orb';
import { GrainOrb } from './upstream/orbe/grain-orb/grain-orb';
import { ParticlesOrb } from './upstream/orbe/particles-orb/particles-orb';
import { SiriSheet } from './upstream/orbe/siri-sheet/siri-sheet';
import type { OrbState } from './upstream/lib/orb-state';

const orbs = {
  'siri-sheet': SiriSheet,
  'aura-field': AuraField,
  'particles-orb': ParticlesOrb,
  'galaxy-orb': GalaxyOrb,
  'grain-orb': GrainOrb,
};

const glContexts = {
  'siri-sheet': 'webgl',
  'aura-field': 'webgl',
  'grain-orb': 'webgl2',
} as const;

export const orbSize = 168;

export function mountVoiceOrbs(
  host: HTMLElement,
  id: keyof typeof orbs,
  state: OrbState,
  levelRef?: { current: number },
) {
  const root = createRoot(host);
  root.render(createElement(orbs[id], { state, size: orbSize, levelRef }));
  return () => {
    const type = id in glContexts ? glContexts[id as keyof typeof glContexts] : null;
    const canvas = host.querySelector('canvas');
    const gl = type === 'webgl2' ? canvas?.getContext('webgl2')
      : type === 'webgl' ? canvas?.getContext('webgl') : null;
    root.unmount();
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  };
}
