import { app, d, enc, envApi, get, go, openDialog, operate, pathParts, query, save, type H } from '../../model'
import { btn, facts, field, link, listing, modal, pending, table, title } from '../../controls'
import { mapLink, pin } from '../search/SearchPage'
import { apiClient } from '../../api/client'
import { formatDateTime } from '../../shared/formatting'
import { validateNatsSubject } from '../../shared/validation'
import type { ServiceInfo } from './types'
export default function services(h: H) {
  const name = pathParts()[1],
    instance = new URLSearchParams(location.search).get('instance')
  const url = envApi() + '/services',
    detail = url + '/' + enc(name)
  const res = get<ServiceInfo[]>(url)
  if (!name)
    return h.div.children(
      title(h, 'Services'),
      listing(
        h,
        'services',
        res.data
          ? table(
              h,
              ['Service', 'Instance', 'Version', 'Endpoints', 'Requests', 'Errors'],
              res.data
                .filter((s) =>
                  [s.name, s.id, s.description].join(' ').toLowerCase().includes(app.search.toLowerCase()),
                )
                .map((s) => [
                  btn(h, s.name, () =>
                    go('/services/' + enc(s.name) + query({ instance: s.id, environmentId: app.env })),
                  ).attr('aria-label', 'Open ' + s.name + ' instance ' + s.id),
                  s.id,
                  s.version,
                  s.endpoints.length,
                  s.stats?.numRequests ?? '—',
                  s.stats?.numErrors ?? '—',
                ]),
              'No services discovered',
            )
          : pending(h, res),
      ),
    )
  const single = instance ? undefined : get<ServiceInfo>(detail)
  const svc = instance ? res.data?.find((s) => s.id === instance && s.name === name) : single?.data
  if (!svc)
    return h.div
      .class('stack')
      .children(
        link(h, 'Back to services', '/services'),
        instance && res.data
          ? h.p.attr('role', 'alert').children('Service instance not found')
          : pending(h, single ?? res),
      )
  const stats = svc.stats,
    v = d(),
    env = get<{ name: string }>(envApi()).data?.name ?? app.env
  return h.div.class('stack').children(
    link(h, 'Services', '/services'),
    title(
      h,
      name,
      pin(h, 'Service', name),
      mapLink(h, 'Service', name),
      operate() ? btn(h, 'Live service request', () => openDialog('Live service request'), true) : null,
    ),
    h.p.children(svc.description),
    facts(h, {
      Instance: svc.id,
      Version: svc.version,
      Requests: stats?.numRequests,
      Errors: stats?.numErrors,
      'Processing time': stats?.processingTime,
      Started: formatDateTime(stats?.started),
    }),
    h.section.class('panel listing').children(
      table(
        h,
        ['Endpoint', 'Subject', 'Queue group'],
        svc.endpoints.map((e) => [e.name, e.subject, e.queueGroup ?? '—']),
      ),
    ),
    app.dialog === 'Live service request'
      ? modal(
          h,
          [
            h.div
              .class('tools')
              .children(...svc.endpoints.map((e) => btn(h, e.subject, () => (v.subject = e.subject)))),
            field(h, 'subject', 'Subject'),
            field(h, 'payload', 'Payload', '', 'area'),
            h.p.children(
              'Send a live request to ',
              v.subject || 'a subject',
              ' in ',
              env,
              '. Any subscribed instance may process it and change data.',
            ),
            v.response !== undefined ? h.pre.children(v.response) : null,
          ],
          'Send live request',
          () =>
            save(
              () =>
                apiClient.post<{ response: string }>(detail + '/test', {
                  subject: v.subject,
                  payload: v.payload || undefined,
                }),
              '',
              (r) => openDialog('Live service request', { ...v, response: r.data.response }),
            ),
          !!validateNatsSubject(v.subject ?? ''),
        )
      : null,
  )
}
