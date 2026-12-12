// Общее состояние UI-модулей.
import { Lang } from './i18n';
import { WarnItem } from './psd-read';
import { ImportSettings } from '../types';

export const state = {
  lang: 'ru' as Lang,
  busy: false,
  currentFile: null as File | null,
  lastWarnings: [] as WarnItem[],
  lastSettings: null as ImportSettings | null,
  /** DataURL превью загруженного PSD для левой половины dropzone. */
  psdPreview: null as string | null,
  statusKey: 'status.idle',
  statusParams: undefined as Record<string, string | number> | undefined,
};