/**
 * Standards Support Matrix (§15.1, D1-5) — 17 rows, each TRUE in software or
 * explicitly Partial/ROADMAP, with an in-product evidence route per row.
 * No gray claims.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';

interface StandardRow {
  standard: string;
  support: 'In' | 'Partial' | 'ROADMAP';
  where: string;
  evidence_route: string;
}

const SUPPORT_COLOR: Record<StandardRow['support'], 'green' | 'severity-medium' | 'grey'> = {
  In: 'green',
  Partial: 'severity-medium',
  ROADMAP: 'grey',
};

export default function StandardsPage(): JSX.Element {
  const [rows, setRows] = useState<StandardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    api.get<{ items: StandardRow[] }>('/api/v1/standards')
      .then((r) => setRows(r.items))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Every row is TRUE in software or explicitly Partial/ROADMAP — no gray claims. The evidence column links to the screen where the standard is exercised in this console."
        >
          Standards Matrix
        </Header>
      }
    >
      <Table
        header={<Header variant="h2" counter={`(${rows.length})`}>Open-standards support (D1-5)</Header>}
        items={rows}
        trackBy="standard"
        loading={loading}
        wrapLines
        columnDefinitions={[
          { id: 'standard', header: 'Standard', cell: (r) => <Box fontWeight="bold">{r.standard}</Box>, width: 300 },
          { id: 'support', header: 'Support', cell: (r) => <Badge color={SUPPORT_COLOR[r.support]}>{r.support}</Badge>, width: 110 },
          { id: 'where', header: 'Where it lives', cell: (r) => r.where },
          {
            id: 'evidence',
            header: 'Evidence',
            width: 170,
            cell: (r) => <Link onFollow={() => navigate(r.evidence_route)}>{r.evidence_route}</Link>,
          },
        ]}
        empty={
          <Box textAlign="center" color="text-body-secondary" padding="l">
            Matrix unavailable — check the admin service.
          </Box>
        }
      />
    </ContentLayout>
  );
}
