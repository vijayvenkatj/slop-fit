import { StyleSheet } from 'react-native';
import { C, GAP, GUTTER } from '@/theme';

export const tabStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
  },
  scroll: {
    paddingHorizontal: GUTTER,
    gap: GAP,
  },
  headerRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 26,
    fontWeight: '500',
    letterSpacing: -0.5,
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 28,
  },
  button: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
