import { createContext, useContext } from 'react';
import { NotesColors } from '@/constants/notes-theme';

export const Appearance = createContext({
  colors: NotesColors.light as (typeof NotesColors)[keyof typeof NotesColors],
  theme: 'system',
  setTheme: (_theme: string) => {},
});

export function useAppearance() {
  return useContext(Appearance);
}
