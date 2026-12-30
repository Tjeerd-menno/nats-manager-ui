import { useState } from 'react';
import { useDocumentTitle } from '@mantine/hooks';
import { TextInput, PasswordInput, Button, Paper, Title, Stack, Alert, Center, Divider } from '@mantine/core';
import { IconAlertCircle, IconLogin } from '@tabler/icons-react';
import { preloadAppLayout } from './loadAppLayout';
import { useAuth } from './useAuth';
import { extractProblemDetails } from '../../api/client';

export function LoginPage() {
  useDocumentTitle('Sign in · NATS Manager');
  const { authConfig, login, loginWithOidc } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);

    try {
      await login({ username, password });
    } catch (err) {
      const problem = extractProblemDetails(err);
      setError(problem?.detail ?? 'Login failed. Please check your credentials.');
      setIsSubmitting(false);
    }
  };

  return (
    <Center mih="100vh" px="md">
      <Paper p={{ base: 'md', xs: 'xl' }} radius="md" w="100%" maw={420} withBorder style={{ overflowWrap: 'anywhere' }}>
        <Stack align="center" mb="lg">
          <Title order={1} size="h2" c="indigo">NATS Manager</Title>
        </Stack>
        <form onInput={preloadAppLayout} onSubmit={handleSubmit}>
          <Stack>
            {error && (
              <Alert color="red" icon={<IconAlertCircle size={16} />}>
                {error}
              </Alert>
            )}
            <TextInput
              label="Username"
              disabled={isSubmitting}
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.currentTarget.value)}
              required
              autoFocus
            />
            <PasswordInput
              label="Password"
              disabled={isSubmitting}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
              required
            />
            <Button
              type="submit"
              loading={isSubmitting}
              fullWidth
              leftSection={<IconLogin size={16} />}
            >
              Sign in
            </Button>
            {authConfig.oidcEnabled && (
              <>
                <Divider label="or" labelPosition="center" />
                <Button
                  type="button"
                  variant="outline"
                  h="auto"
                  py="xs"
                  styles={{ label: { whiteSpace: 'normal' } }}
                  fullWidth
                  leftSection={<IconLogin size={16} />}
                  onPointerEnter={preloadAppLayout}
                  onFocus={preloadAppLayout}
                  disabled={isSubmitting}
                  onClick={() => {
                    setIsSubmitting(true);
                    setPassword('');
                    loginWithOidc();
                  }}
                >
                  Sign in with OpenID Connect
                </Button>
              </>
            )}
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
