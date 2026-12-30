import { Alert } from '@mantine/core';
import { isAxiosError } from 'axios';

interface WriteErrorProps {
  error: unknown;
  action: string;
  conflict?: string;
}

export function WriteError({ error, action, conflict }: Readonly<WriteErrorProps>) {
  if (!error) return null;
  const status = isAxiosError(error) ? error.response?.status : undefined;
  let advice = 'Check the resource before trying again. The server may have received your request.';
  if (status === 403) advice = 'Check your operator access in this environment.';
  if (status === 409) advice = conflict ?? 'The name may already be in use. Check the existing resource or choose another name.';
  if (status === 400) advice = 'Review the values and try again.';

  return <Alert color="red" role="alert" title={'Could not ' + action + '.'}>{advice}</Alert>;
}
