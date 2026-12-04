import { useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { colors } from '@/theme';

/** Lightweight sparkline that fills its container width. */
export function TrendChart({ data, height = 70, color = colors.warning }: { data: number[]; height?: number; color?: string }) {
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width);

  const min = Math.min(...data) - 4;
  const max = Math.max(...data) + 4;
  const pad = 4;
  const pts = data.map((v, i) => [
    pad + (i * (w - pad * 2)) / Math.max(1, data.length - 1),
    pad + (1 - (v - min) / (max - min)) * (height - pad * 2),
  ]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${w - pad},${height} L${pad},${height} Z`;
  const last = pts[pts.length - 1];

  return (
    <View onLayout={onLayout} style={{ height }} accessibilityLabel={`Trend from ${data[0]} to ${data[data.length - 1]}`}>
      {w > 0 && (
        <Svg width={w} height={height}>
          <Defs>
            <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity={0.25} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={area} fill="url(#fill)" />
          <Path d={line} stroke={color} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          <Circle cx={last[0]} cy={last[1]} r={4} fill={color} />
        </Svg>
      )}
    </View>
  );
}
