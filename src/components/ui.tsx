import React from 'react';
import {
  StyleSheet,
  Text as RNText,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { C, F } from '@/theme';

export type AppTextProps = TextProps & { children?: React.ReactNode };

/** Inter Tight wrapper: maps fontWeight onto the loaded font families. */
export function Text({ style, children, maxFontSizeMultiplier = 1.3, ...rest }: AppTextProps) {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle & { fontWeight?: string | number };
  const weight = String(flat.fontWeight ?? '400');
  const family =
    weight === '300' || weight === 'light'
      ? F.light
      : weight === '500' || weight === 'medium'
        ? F.medium
        : weight === '600' || weight === 'semibold' || weight === 'bold' || weight === '700'
          ? F.semi
          : F.regular;
  const { fontWeight: _fw, ...restStyle } = flat;
  const color = restStyle.color ?? C.ink1;
  return (
    <RNText
      allowFontScaling
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      {...rest}
      style={[restStyle, { color, fontFamily: family }]}
    >
      {children}
    </RNText>
  );
}

export type IconName =
  | 'back'
  | 'chevronRight'
  | 'chevronDown'
  | 'calendar'
  | 'plus'
  | 'search'
  | 'close'
  | 'trash'
  | 'import'
  | 'export'
  | 'restore'
  | 'doc'
  | 'alert'
  | 'scale'
  | 'protein'
  | 'carbs'
  | 'fat'
  | 'flame'
  | 'micro'
  | 'target'
  | 'home'
  | 'menu'
  | 'bars'
  | 'user'
  | 'minus'
  | 'arrowDown'
  | 'bin';

export function Icon({
  name,
  size = 20,
  color = C.ink1,
  strokeWidth = 1.8,
}: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  let body: React.ReactNode;
  switch (name) {
    case 'back':
      body = <Path d="m15 18-6-6 6-6" />;
      break;
    case 'chevronRight':
      body = <Path d="m9 18 6-6-6-6" />;
      break;
    case 'chevronDown':
      body = <Path d="m6 9 6 6 6-6" />;
      break;
    case 'calendar':
      body = (
        <>
          <Rect x="3" y="5" width="18" height="16" rx="3" />
          <Path d="M3 10h18M8 3v4M16 3v4" />
        </>
      );
      break;
    case 'plus':
      body = <Path d="M12 5v14M5 12h14" />;
      break;
    case 'search':
      body = (
        <>
          <Circle cx="11" cy="11" r="7" />
          <Path d="m20 20-3.5-3.5" />
        </>
      );
      break;
    case 'close':
      body = <Path d="M6 6l12 12M18 6 6 18" />;
      break;
    case 'trash':
      body = <Path d="M9 5h11v14H9l-6-7zM12 9l5 6M17 9l-5 6" />;
      break;
    case 'import':
      body = <Path d="M12 4v11M7 10l5 5 5-5M5 20h14" />;
      break;
    case 'export':
      body = <Path d="M12 15V4M7 9l5-5 5 5M5 20h14" />;
      break;
    case 'restore':
      body = <Path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4" />;
      break;
    case 'doc':
      body = <Path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" />;
      break;
    case 'alert':
      body = (
        <>
          <Circle cx="12" cy="12" r="9" />
          <Path d="M12 7v6M12 16.5v.5" />
        </>
      );
      break;
    case 'scale':
      body = <Path d="M7 4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4zM8 10a5 5 0 0 1 8 0M12 11l2-3" />;
      break;
    case 'protein':
      body = <Path d="M12 3c-4 0-7 6-7 10a7 7 0 0 0 14 0c0-4-3-10-7-10z" />;
      break;
    case 'carbs':
      body = (
        <Path d="M12 21V8M12 8c-3 0-4-3-4-5 2 0 4 1 4 5zm0 0c3 0 4-3 4-5-2 0-4 1-4 5zM12 15c-3 0-4-3-4-5 2 0 4 1 4 5zm0 0c3 0 4-3 4-5-2 0-4 1-4 5z" />
      );
      break;
    case 'fat':
      body = <Path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z" />;
      break;
    case 'flame':
      body = <Path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-5 1-8z" />;
      break;
    case 'micro':
      body = (
        <>
          <Circle cx="8" cy="8" r="3" />
          <Circle cx="16" cy="8" r="3" />
          <Circle cx="8" cy="16" r="3" />
          <Circle cx="16" cy="16" r="3" />
        </>
      );
      break;
    case 'target':
      body = (
        <>
          <Circle cx="12" cy="12" r="8" />
          <Circle cx="12" cy="12" r="4" />
          <Circle cx="12" cy="12" r="0.8" />
        </>
      );
      break;
    case 'home':
      body = <Path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />;
      break;
    case 'menu':
      body = <Path d="M4 6h16M4 12h16M4 18h10" />;
      break;
    case 'bars':
      body = <Path d="M5 20V11M12 20V5M19 20v-6" />;
      break;
    case 'user':
      body = <Path d="M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />;
      break;
    case 'minus':
      body = <Path d="M5 12h14" />;
      break;
    case 'arrowDown':
      body = <Path d="M12 5v14M6 13l6 6 6-6" />;
      break;
    case 'bin':
      body = <Path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" />;
      break;
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {body}
    </Svg>
  );
}

export interface FieldInputProps extends TextInputProps {
  label?: string;
  error?: string | null;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
}

export function FieldInput({ label, error, containerStyle, inputStyle, style, accessibilityLabel, ...rest }: FieldInputProps) {
  return (
    <View style={[{ gap: 6 }, containerStyle]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        {...rest}
        maxFontSizeMultiplier={rest.maxFontSizeMultiplier ?? 1.3}
        accessibilityLabel={accessibilityLabel ?? label}
        placeholderTextColor={rest.placeholderTextColor ?? C.placeholder}
        style={[
          styles.input,
          error ? styles.inputError : null,
          inputStyle,
          style,
        ]}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function IconCircle({
  name,
  size = 44,
  iconSize = 20,
  bg = C.bgSunken,
  color = C.ink1,
}: {
  name: IconName;
  size?: number;
  iconSize?: number;
  bg?: string;
  color?: string;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={name} size={iconSize} color={color} strokeWidth={1.6} />
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 12,
    color: C.ink2,
  },
  input: {
    height: 48,
    borderRadius: 16,
    backgroundColor: C.bgSunken,
    paddingHorizontal: 16,
    fontSize: 16,
    color: C.ink1,
    fontFamily: F.regular,
    paddingVertical: 0,
  },
  inputError: {
    borderWidth: 1.5,
    borderColor: C.danger,
    backgroundColor: C.bgCard,
  },
  error: {
    fontSize: 12,
    color: C.danger,
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
  },
});
