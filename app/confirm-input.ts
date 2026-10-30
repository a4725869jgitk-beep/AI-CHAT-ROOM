// Confirmation words and counts are compared exactly. People type them with
// an IME that may produce full-width letters/digits or paste a stray space,
// so normalise as they type: full-width ASCII -> half-width, ideographic
// space -> space, and no leading/trailing whitespace.
export function confirmInput(v:string){return v.replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replace(/　/g,' ').trim()}
