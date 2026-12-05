import type { IToastMessage } from '@/core';

export interface IToastViewportProps {
  toasts: IToastMessage[];
  theme: 'light' | 'dark';
  onDismiss: (id: string) => void;
}

export interface IToastItemProps {
  id: string;
  isLight: boolean;
  kind: IToastMessage['kind'];
  message: string;
  onDismiss: (id: string) => void;
  toastId: string;
}
