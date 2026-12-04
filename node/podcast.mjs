// Newest episode of a podcast -> transcript + AI summary (Node 18+, no dependencies).
// Usage: APIFY_TOKEN=... node podcast.mjs "https://podcasts.apple.com/us/podcast/the-daily/id1200361736"
const url = process.argv[2] ?? 'https://podcasts.apple.com/us/podcast/the-daily/id1200361736';
const endpoint = 'https://api.apify.com/v2/acts/michail-data-tools~podcast-audio-transcriber/run-sync-get-dataset-items';

const res = await fetch(`${endpoint}?token=${process.env.APIFY_TOKEN}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ urls: [{ url }], maxEpisodesPerFeed: 1, aiAnalysis: 'summary' }),
});
if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
const items = await res.json();
console.log(JSON.stringify(items, null, 2));
