/** The app's own short sounds, imported as bundled assets. */
declare module '*.wav' {
  const source: number;
  export default source;
}

/** The bundled adhan recordings, imported as bundled assets. */
declare module '*.ogg' {
  const source: number;
  export default source;
}
