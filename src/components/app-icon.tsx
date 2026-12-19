import { BRAND } from "@/lib/brand";

/**
 * The PixDesk mark (a 2×2 grid) for Next's ImageResponse: icons, the Apple touch icon.
 * `inset` shrinks the grid for maskable icons, whose edges a phone may crop.
 */
export function AppIconMark({
  size,
  inset = 0.22,
  rounded = true,
}: {
  size: number;
  inset?: number;
  rounded?: boolean;
}) {
  const pad = size * inset;
  const gap = size * 0.06;
  const cell = (size - pad * 2 - gap) / 2;
  const square = (x: number, y: number) => (
    <div
      style={{
        position: "absolute",
        left: pad + x * (cell + gap),
        top: pad + y * (cell + gap),
        width: cell,
        height: cell,
        borderRadius: cell * 0.22,
        background: "#ffffff",
        opacity: x === 1 && y === 0 ? 0.75 : 1,
      }}
    />
  );
  return (
    <div
      style={{
        width: size,
        height: size,
        position: "relative",
        display: "flex",
        background: BRAND.primary,
        borderRadius: rounded ? size * 0.22 : 0,
      }}
    >
      {square(0, 0)}
      {square(1, 0)}
      {square(0, 1)}
      {square(1, 1)}
    </div>
  );
}
