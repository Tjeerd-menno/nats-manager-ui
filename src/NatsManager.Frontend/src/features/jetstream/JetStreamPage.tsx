import { Link, useLocation, useParams, useNavigate } from 'react-router-dom';
import { Title, Stack, Breadcrumbs, Anchor } from '@mantine/core';
import { StreamList } from './components/StreamList';
import { StreamDetail } from './components/StreamDetail';
import { ConsumerDetail } from './components/ConsumerDetail';

export default function JetStreamPage() {
  const { streamName, consumerName } = useParams<{ streamName: string; consumerName: string }>();
  const navigate = useNavigate();
  const { search } = useLocation();
  // A list can change environments before the next stream opens.
  const filters = new URLSearchParams(search);
  filters.delete('environmentId');
  const listSearch = filters.size ? '?' + filters.toString() : '';
  const listPath = '/jetstream/streams' + listSearch;
  const streamPath = `/jetstream/streams/${encodeURIComponent(streamName ?? '')}`;

  if (consumerName && streamName) {
    const backToStream = streamPath + search;
    return (
      <Stack>
        <Breadcrumbs>
          <Anchor component={Link} to={listPath}>Streams</Anchor>
          <Anchor component={Link} to={backToStream}>{streamName}</Anchor>
          <span>{consumerName}</span>
        </Breadcrumbs>
        <ConsumerDetail streamName={streamName} consumerName={consumerName} backToStream={backToStream} />
      </Stack>
    );
  }

  if (streamName) {
    return (
      <Stack>
        <Breadcrumbs>
          <Anchor component={Link} to={listPath}>Streams</Anchor>
          <span>{streamName}</span>
        </Breadcrumbs>
        <StreamDetail
          streamName={streamName}
          onConsumerSelect={(name) => navigate(`${streamPath}/consumers/${name}${search}`)}
          onDeleted={() => navigate(listPath)}
        />
      </Stack>
    );
  }

  return (
    <Stack>
      <Title order={1} size="h2">JetStream Streams</Title>
      <StreamList />
    </Stack>
  );
}
