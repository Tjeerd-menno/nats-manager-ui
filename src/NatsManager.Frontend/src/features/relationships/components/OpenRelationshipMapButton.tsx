import { createPath, useLocation } from 'react-router-dom';
import { Button } from '@mantine/core';
import { IconShare2 } from '@tabler/icons-react';
import { useAppNavigate } from '../../../shared/useAppNavigate';
import type { ResourceType } from '../types';

interface OpenRelationshipMapButtonProps {
  environmentId: string;
  resourceType: ResourceType;
  resourceId: string;
  label?: string;
}

export function OpenRelationshipMapButton({
  environmentId,
  resourceType,
  resourceId,
  label = 'View Relationships',
}: Readonly<OpenRelationshipMapButtonProps>) {
  const navigate = useAppNavigate();
  const location = useLocation();

  const handleClick = () => {
    const params = new URLSearchParams({ resourceType, resourceId });
    navigate(`/environments/${environmentId}/relationships?${params.toString()}`, { state: { fromResource: createPath(location) } });
  };

  return (
    <Button
      variant="light"
      size="sm"
      maw="100%" h="auto" py="xs" px={{ base: 'xs', sm: 'md' }}
      styles={{ label: { whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: 1.2 } }}
      leftSection={<IconShare2 size={14} />}
      onClick={handleClick}
    >
      {label}
    </Button>
  );
}
