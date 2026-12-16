---
title: Using the Cloud API
description: List team runs and register logs and match videos in DogLog Cloud from your own tools.
---

Use the API to group logs and videos from the same match into a run in DogLog Studio. Your tool uploads files to team storage and sends their paths and metadata to Cloud. Moving or removing a record in Cloud leaves the files in storage untouched.

**Base URL** `https://api.doglog.studio`

See the [API reference](/studio/http-api/reference) or download the [OpenAPI 3.1 specification](https://api.doglog.studio/v1/openapi.json).

## Authentication

When a team admin connects writable storage, Studio writes the team's key to `.doglog/api-key` at the root of that storage. Read the file directly from storage each time your tool runs. Cloud revokes the key as soon as an admin removes a member or changes storage credentials. The API is available again once Studio writes a new key. Read-only connections leave the Cloud API off.

Send the key in the `Authorization: Bearer <key>` header. Anyone with the key can read and change the team's run and file records. The key grants no access to dashboards, members, invites, or team settings.

## List runs and files

From the root of your mounted team storage, call [`GET /v1/runs`](/studio/http-api/reference/operations/listruns) to see which files Cloud already knows about.

```sh
curl -H "Authorization: Bearer $(cat .doglog/api-key)" \
  https://api.doglog.studio/v1/runs
```

Pass each page's `nextCursor` as the next request's `cursor` until `nextCursor` is `null`. Cloud paginates by file, so the same run can appear on multiple pages. Match files to runs by `runId`.

## Register logs and videos

Upload the log and video to team storage, then send the following JSON to [`POST /v1/changes`](/studio/http-api/reference/operations/applychanges). Use paths relative to the storage root.

Choose a unique key for each run. Cloud creates the run the first time it sees the key. Using the same key for both files groups them together in Studio.

```json
{
	"changes": [
		{
			"type": "add",
			"kind": "log",
			"path": "CAPH/Q18/robot.wpilog",
			"run": { "key": "2027-CAPH-Q18" },
			"details": { "event": "CAPH", "match": "Q18", "team": 581 }
		},
		{
			"type": "add",
			"kind": "video",
			"path": "CAPH/Q18/stands.mp4",
			"run": { "key": "2027-CAPH-Q18" },
			"camera": "Stands",
			"offset": -3.42
		}
	]
}
```

Studio adds `offset` in seconds to the log time. Here, 10 seconds into the log corresponds to 6.58 seconds into the video.

## Recover from errors

If Cloud rejects a request, check the error message for invalid fields. If authentication fails, read the key from storage again and check the `Authorization` header.

If a request times out or Cloud returns a server error, list the files again to see which changes took effect before retrying.
