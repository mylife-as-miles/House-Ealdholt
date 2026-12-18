/** Words for the observer's eagle form, shared by Desktop and Native (the observer's own panels are English-only). */
export const EAGLE_COPY = Object.freeze({
  dockLabel: 'Eagle',
  takeWing: 'Take wing',
  godMode: 'God mode',
  /** The dock button while flying (the dock's buttons are narrow). */
  dockGodLabel: 'God',
  becomeEagle: 'Become the eagle',
  preparing: 'Taking wing…',
  mapTitle: 'Map',
  mapHint: 'Click the map to fly there',
  firstPerson: 'Eagle’s eyes',
  thirdPerson: 'Behind the eagle',
  /** Desktop key help, shown while flying. */
  desktopKeys: Object.freeze([
    Object.freeze({ keys: 'W / S', action: 'Faster / slower' }),
    Object.freeze({ keys: 'A / D', action: 'Bank left / right' }),
    Object.freeze({ keys: 'Space / C', action: 'Climb / dive' }),
    Object.freeze({ keys: 'Mouse', action: 'Look and steer (click to capture)' }),
    Object.freeze({ keys: 'Shift', action: 'Stoop at full speed' }),
    Object.freeze({ keys: 'V', action: 'Eagle’s eyes / behind the eagle' }),
    Object.freeze({ keys: 'M', action: 'Large map' }),
    Object.freeze({ keys: 'G', action: 'God mode' }),
  ]),
  desktopToggleKey: 'G',
  /** Native: seated eagle's-eye, never smooth flight. */
  nativeIntro: 'The whole land lies before you. Point at the map in your hand to rise to a perch.',
  nativePerches: Object.freeze({ village: 'Over the village', 'western-fort': 'The western fort', 'temple-ruins': 'The temple', riverside: 'The riverside', land: 'The whole land' } as Record<string, string>),
  nativeReturn: 'Back to the village',
});
