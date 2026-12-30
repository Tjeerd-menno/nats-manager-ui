import type { ReactNode } from 'react';
import { Anchor, Table } from '@mantine/core';
import { Link, useNavigate } from 'react-router-dom';
import { useRowActivation } from './useRowActivation';

interface ResourceLinkRowProps {
  name: string;
  to: string;
  summary: ReactNode;
  children: ReactNode;
}

export function ResourceLinkRow({ name, to, summary, children }: Readonly<ResourceLinkRowProps>) {
  const navigate = useNavigate();
  const activation = useRowActivation(() => navigate(to));
  return (
    <Table.Tr h={43} style={{ cursor: 'pointer' }} {...activation}>
      <Table.Td>
        <Anchor component={Link} to={to} className="resource-name" fw={500} underline="always">{name}</Anchor>
        {summary}
      </Table.Td>
      {children}
    </Table.Tr>
  );
}
