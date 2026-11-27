# VoiceOrbs

The five components come from [VoiceOrbs by Alexis Munoz](https://voiceorbs.vercel.app/) at [commit 8b2799917734f52c9293a489e08982ca5b0187e9](https://github.com/amunozdev/voiceorbs/tree/8b2799917734f52c9293a489e08982ca5b0187e9), under the MIT license. See [VoiceOrbs license](LICENSE-voiceorbs.txt).

- [Siri Sheet](https://voiceorbs.vercel.app/orbs/siri-sheet)
- [Aura Field](https://voiceorbs.vercel.app/orbs/aura-field)
- [Particles Orb](https://voiceorbs.vercel.app/orbs/particles-orb)
- [Galaxy Orb](https://voiceorbs.vercel.app/orbs/galaxy-orb)
- [Grain Orb](https://voiceorbs.vercel.app/orbs/grain-orb)

The bundle uses the upstream components, shaders, palettes, animation, CSS fallback, and reduced-motion handling. The local entry mounts the original components and forwards Sotto’s state and level. Sotto scales the default 168 px output to fit each host. Galaxy Orb uses Canvas 2D. The build changes Grain Orb’s capability check to require WebGL 2, so its original CSS fallback also appears on WebGL 1.

The generated `voiceorbs.js` contains React and React DOM 19.2.4 and Scheduler 0.27.0. See [React license](LICENSE-react.txt). For Grain Orb it includes [Paper Shaders](https://github.com/paper-design/shaders/tree/f9f2a8b2edeb78ec59256c4dc571f5eaf943d798) and Paper Shaders React 0.0.77, with their [Apache-2.0 license](LICENSE-paper-shaders.txt) and [notice](NOTICE-paper-shaders.txt). All published JavaScript files in these packages are byte-identical to 0.0.76, the dependency locked by the VoiceOrbs commit. The grain noise texture is embedded in the bundle. Sotto loads the bundle from its own server and requires no runtime connection to third parties.

Run `bash build.sh` in this directory to rebuild from the pinned commit with esbuild 0.25.12. To reuse a local clone that contains the commit, pass its absolute path to the script.
