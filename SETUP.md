# Move the data to Neon (one time, about 10 minutes)

Same setup as the One & Done league: **GitHub** keeps the code, **Vercel** runs the site,
**Neon** stores the data, and **cron-job.org** pokes the site every 15 minutes to update it.
After this, nothing runs in Codespaces or GitHub Actions, and data updates never touch the code,
so Claude can push changes straight to GitHub and Vercel puts them live in about a minute.

## Step 1. Add the database (Neon, inside Vercel)

1. Open the **cfb-edge** project in Vercel and click the **Storage** tab.
2. Click **Create Database**, choose **Neon** (Serverless Postgres), and click **Continue**.
3. **Region:** Washington, D.C. (iad1). **Auth:** off. **Plan:** Free. Click **Continue**, then **Create**.
4. On **Connect a Project**, pick **cfb-edge** and click **Connect** (leave the environments checked).
   This adds `DATABASE_URL` to the project for you.

You don't need to create any tables; the site makes them itself.

## Step 2. Add a password for the updater

In Vercel: **cfb-edge > Settings > Environment Variables**, add:

| Name | Value |
|---|---|
| `CRON_SECRET` | a long made-up password, letters and numbers only, 30+ characters. Save it in your Notes. |

`CFBD_API_KEY` should already be there (the Line Movement tab uses it). If not, add it too.

Then **Deployments > ⋯ next to the top one > Redeploy**.

## Step 3. Fill the database once

Open this in your browser (your site link, your CRON_SECRET):

```
https://YOUR-SITE/api/cron/tick?key=YOUR-CRON-SECRET
```

Each visit runs one update and shows what it did. The first visit copies the last snapshot from
GitHub into Neon, so nothing is pulled from scratch. You don't have to keep refreshing; Step 4 does it.

## Step 4. Turn on the 15-minute updater (cron-job.org)

1. In https://console.cron-job.org (the same account as One & Done), click **Create cronjob**.
2. **Title:** `Sports Trends`. **URL:** the same link as Step 3. **Schedule:** every 15 minutes.
3. Click **Create**. In **History** you want to see **200 OK**.
   (`403` means the key doesn't match `CRON_SECRET`; `404` means the site link is wrong.)

## What runs when

- **Every 15 minutes:** confirmed soccer lineups for matches kicking off in the next 90 minutes.
- **Plus one data job per run, when it's due:** football every 12 hours; basketball and each soccer
  competition every 6 hours. A failed job retries an hour later.
- **Refresh something right now:** add `&job=` to the link, for example
  `...&job=soccer:ucl` (or `football`, `basketball`, `soccer:epl`, `soccer:unl`, `soccer:cnl`,
  `soccer:afcon`, `lineups`).
- **See the last runs:** add `&status=1`.

## Neon's free limits

Neon's free database sleeps when idle and gets a monthly allowance of awake time. A 15-minute
timer keeps it well inside that (the same reasoning as One & Done), and the site caches data
for 2 minutes so visitors don't keep waking it.
