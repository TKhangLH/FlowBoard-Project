import http from 'k6/http';
import { check, sleep } from 'k6';

const baseUrl = (__ENV.BASE_URL || '').trim().replace(/\/+$/, '');
if (!/^https?:\/\/[^/?#\s]+$/.test(baseUrl)) {
  throw new Error('Set BASE_URL to the Staging API origin, without /health.');
}

export const options = {
  vus: 1,
  duration: '15s',
  thresholds: { checks: ['rate==1'] },
};

export default function () {
  const response = http.get(`${baseUrl}/health`, {
    redirects: 0,
    timeout: '5s',
  });

  check(response, {
    'health returns HTTP 200': (result) => result.status === 200,
    'health returns the FlowBoard status': (result) => {
      try {
        return result.json('data.status') === 'FlowBoard API is running';
      } catch {
        return false;
      }
    },
  });

  sleep(1);
}
