import { Circle, Path, Rect, Svg } from 'react-native-svg';

/**
 * The button that shows the differences with شعبة: a page with its lines, the
 * line that differs in gold with a mark on it. Drawn as one 24-unit shape and
 * scaled to whatever the navbar asks for, so it never distorts on a small
 * screen. The frame and the plain lines take the colour the navbar gives its
 * other icons; the gold is passed in so it stays readable in both themes.
 */
export function ShubaDiffIcon({
  size = 18,
  color,
  accent,
}: {
  size?: number;
  color: string;
  accent: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x={3.2}
        y={3.6}
        width={17.6}
        height={16.8}
        rx={3}
        stroke={color}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
      <Path
        d="M7.4 8.6h9.2"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        opacity={0.75}
      />
      <Path
        d="M7.4 12.4h5.4"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        opacity={0.75}
      />
      <Path d="M7.4 16.2h6.6" stroke={accent} strokeWidth={1.9} strokeLinecap="round" />
      <Circle cx={17.2} cy={16.2} r={1.7} fill={accent} />
    </Svg>
  );
}
