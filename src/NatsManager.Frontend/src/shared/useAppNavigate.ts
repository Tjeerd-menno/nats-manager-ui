import { useCallback } from 'react';
import { useNavigate, type NavigateOptions } from 'react-router-dom';
import { showError } from './notifications';

export function useAppNavigate() {
  const navigate = useNavigate();
  return useCallback((...args: [path: string, options?: NavigateOptions]) => {
    navigate(...args)?.catch(() => showError('Could not open this page. Please try again.'));
  }, [navigate]);
}
