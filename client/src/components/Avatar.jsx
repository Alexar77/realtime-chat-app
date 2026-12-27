// The first letter of the name, with a colour that is always the same for that name
export default function Avatar({ name, online }) {
  const hue = [...name].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 360, 7);
  return (
    <span className="avatar" style={{ "--hue": hue }} aria-hidden="true">
      {[...name][0].toUpperCase()}
      {online && <span className="dot" />}
    </span>
  );
}
