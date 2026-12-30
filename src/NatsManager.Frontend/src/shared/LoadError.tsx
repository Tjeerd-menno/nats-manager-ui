import { Alert, Button, Group, Text } from '@mantine/core';
import { isAxiosError } from 'axios';
import { Link } from 'react-router-dom';

interface LoadErrorProps {
  resource: string;
  retry: () => void;
  error?: unknown;
  backTo?: string;
  backLabel?: string;
  dataUpdatedAt?: number;
}

export function LoadError({ resource, retry, error, backTo, backLabel = 'Back to list', dataUpdatedAt }: Readonly<LoadErrorProps>) {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  const denied = status === 403;
  let message = 'Could not load ' + resource + '.';
  if (denied) message = 'You do not have access to ' + resource + '.';
  if (status === 404) message = 'Could not find ' + resource + '.';

  const back = backTo && (
    <Button component={Link} to={backTo} size="xs" variant={denied ? 'default' : 'subtle'}>{backLabel}</Button>
  );

  return (
    <Alert color="red" title={message} role="alert">
      {denied && <Text size="sm">Check the selected environment. If it’s correct, ask an administrator for access before retrying.</Text>}
      {dataUpdatedAt ? <Text size="sm">Showing data from {new Date(dataUpdatedAt).toLocaleString()}.</Text> : null}
      <Group gap="xs" mt="xs">
        {denied && back}
        <Button size="xs" variant={denied && backTo ? 'subtle' : 'default'} onClick={() => retry()}>Retry</Button>
        {!denied && back}
      </Group>
    </Alert>
  );
}
