import type { ReactNode } from 'react';
import { useRowActivation } from './useRowActivation';
import { ActionIcon, Table } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';

interface ActionRowProps {
  label: string;
  onActivate: () => void;
  expanded?: boolean;
  children: ReactNode;
}

export function ActionRow({ label, onActivate, expanded, children }: Readonly<ActionRowProps>) {
  const activation = useRowActivation(onActivate);
  const Chevron = expanded ? IconChevronDown : IconChevronRight;

  return (
    <Table.Tr h={43} style={{ cursor: 'pointer' }} {...activation}>
      {children}
      <Table.Td className="row-action" w={40} px={6}>
        <ActionIcon variant="subtle" color="gray" aria-label={label} aria-expanded={expanded} onClick={onActivate}>
          <Chevron size={16} aria-hidden />
        </ActionIcon>
      </Table.Td>
    </Table.Tr>
  );
}
