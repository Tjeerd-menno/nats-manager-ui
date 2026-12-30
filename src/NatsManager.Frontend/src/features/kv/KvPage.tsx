import { Link, useParams, useNavigate } from 'react-router-dom';
import { useCanOperate } from '../../shared/useCanOperate';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { Text, Title, Stack, Breadcrumbs, Anchor } from '@mantine/core';
import { KvBucketList } from './components/KvBucketList';
import { KvBucketDetail } from './components/KvBucketDetail';
import { KvKeyDetail } from './components/KvKeyDetail';

export default function KvPage() {
  const { bucketName, keyName } = useParams<{ bucketName: string; keyName: string }>();
  const navigate = useNavigate();
  const { selectedEnvironmentId } = useEnvironmentContext();
  const canOperate = useCanOperate(selectedEnvironmentId);

  if (keyName && bucketName) {
    return (
      <Stack>
        <Breadcrumbs>
          <Anchor component={Link} to="/kv/buckets">KV Buckets</Anchor>
          <Anchor component={Link} to={`/kv/buckets/${bucketName}`}>{bucketName}</Anchor>
          <span>{keyName}</span>
        </Breadcrumbs>
        {canOperate ? <KvKeyDetail bucketName={bucketName} keyName={keyName} /> : (
          <Text>{selectedEnvironmentId ? 'Viewing keys requires operator access in this environment.' : 'Select an environment to view this key.'}</Text>
        )}
      </Stack>
    );
  }

  if (bucketName) {
    return (
      <Stack>
        <Breadcrumbs>
          <Anchor component={Link} to="/kv/buckets">KV Buckets</Anchor>
          <span>{bucketName}</span>
        </Breadcrumbs>
        <KvBucketDetail
          canOperate={canOperate}
          bucketName={bucketName}
          onKeySelect={(key) => navigate(`/kv/buckets/${bucketName}/keys/${key}`)}
        />
      </Stack>
    );
  }

  return (
    <Stack>
      <Title order={1} size="h2">Key-Value Store</Title>
      <KvBucketList key={String(canOperate)} canOperate={canOperate} />
    </Stack>
  );
}
