import { describe, expect, it } from 'vitest';
import { flightResponse } from './fixtures.js';
import { call, connect } from './harness.js';

const chart = {
  todayData: [
    { date: '2026-11-27T00:00:00.000Z', views: 3 },
    { date: '2026-11-27T01:00:00.000Z', views: 0 },
  ],
  weekData: [{ date: '2026-11-21', views: 41 }],
  yearData: [
    { date: '2026-10', views: 512 },
    { date: '2026-11', views: 388 },
  ],
  allTimePath: '/api/views/monthly',
  metadata: { timezone: 'UTC' },
};

const breakdowns = {
  referrers: [
    { source: 'discord.com', kind: 'social', views: 210 },
    { source: 'Direct', kind: 'direct', views: 95 },
  ],
  countries: [
    { country: 'DE', views: 180 },
    { country: 'US', views: 77 },
  ],
  devices: [
    { device: 'Desktop', views: 201 },
    { device: 'Mobile', views: 98 },
    { device: 'Tablet', views: 6 },
  ],
};

describe('get_views', () => {
  it('reads the views of each range and the three breakdowns from the dashboard', async () => {
    const { client, requests } = await connect(() => flightResponse(chart, { breakdowns }));
    const { isError, text } = await call(client, 'get_views');

    expect(isError).toBe(false);
    expect(requests).toEqual([{ method: 'GET', path: '/dashboard' }]);
    expect(JSON.parse(text)).toEqual({
      over_time: { today: chart.todayData, week: chart.weekData, year: chart.yearData },
      ...breakdowns,
    });
  });

  it('takes whatever ranges the chart has, and nothing of it that is not a range', async () => {
    const { monthData, ...rest } = { ...chart, monthData: [{ date: '2026-11-01', views: 12 }] };
    const { client } = await connect(() => flightResponse({ ...rest, monthData }, { breakdowns }));
    const views = JSON.parse((await call(client, 'get_views')).text);

    expect(Object.keys(views.over_time)).toEqual(['today', 'week', 'year', 'month']);
    expect(JSON.stringify(views)).not.toContain('/api/views/monthly');
    expect(JSON.stringify(views)).not.toContain('timezone');
  });

  it.each([
    ['the chart', 'allTimePath', [{ breakdowns }]],
    ['the breakdowns', 'breakdowns', [chart]],
  ])('says so when the page does not carry %s', async (_name, prop, components) => {
    const { client } = await connect(() => flightResponse(...components));
    const { isError, text } = await call(client, 'get_views');

    expect(isError).toBe(true);
    expect(text).toContain(`The page /dashboard does not carry the "${prop}" data`);
  });

  it('says that the numbers are not live', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();

    expect(tools.find((listed) => listed.name === 'get_views')?.description).toContain(
      'updates these numbers periodically, not in real time',
    );
  });
});
