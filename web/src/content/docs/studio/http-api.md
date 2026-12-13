---
title: DogLog Cloud HTTP API
description: List team runs and register logs and match videos in DogLog Cloud from your own tools.
sidebar:
  label: Cloud HTTP API
  order: 5
---

Use the API to group logs and videos from the same match into a run in DogLog Studio. Your tool uploads files to team storage and sends their paths and metadata to Cloud. Moving or removing a record in Cloud leaves the files in storage untouched.

**Base URL** `https://api.doglog.studio` · [OpenAPI 3.1 specification](https://api.doglog.studio/v1/openapi.json)

## Authentication

When a team admin connects storage, Studio writes the team's key to `.doglog/api-key` at the root of that storage. Read the file directly from storage each time your tool runs. Studio hides the folder and replaces the key when an admin removes a member or changes storage credentials.

Send the key in the `Authorization: Bearer <key>` header. Anyone with the key can read and change the team's run and file records. The key grants no access to dashboards, members, invites, or team settings.

## List runs and files

`GET /v1/runs` returns files in path order and the runs they belong to. This example assumes your current directory is the root of mounted team storage.

```sh
curl -H "Authorization: Bearer $(cat .doglog/api-key)" \
  'https://api.doglog.studio/v1/runs?limit=100'
```

- `files` lists logs and videos. Match each file's optional `runId` to an `id` in `runs`. A file marked `missing: true` was absent when Studio last checked storage.
- `runs` lists the runs on this page. A run can appear on multiple pages.
- `nextCursor` is the value to send as the next request's `cursor` query parameter. Stop when it's `null`.

Set `limit` to request 1–500 files per page. The default is 100.

## Register logs and videos

`POST /v1/changes` accepts up to 500 changes in order. Send JSON with `Content-Type: application/json`. Cloud returns `{"ok":true}` on success.

After uploading both files, send this request body to group them under one run. Choose a unique key for each run. Cloud creates the run the first time it sees the key.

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

## Change types

Identify a `file` by `{"id":"…"}` or `{"path":"…"}`. Identify a `run` by `{"id":"…"}` or `{"key":"…"}`, except for `removeRun`. Use paths relative to the storage root.

| `type`      | Fields and effect                                                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `add`       | Register a `log` or `video` by `kind` and `path`. Optionally include `size` in bytes, `run`, and run `details`. For a YouTube video, supply `youtube` and `run` instead of a path. |
| `update`    | Set a video's `camera`, `offset`, or `youtube` URL by `file`.                                                                                                                      |
| `details`   | Set a run's metadata with `run` and `details`.                                                                                                                                     |
| `move`      | Update a path after moving a file in storage. Supply `from` and `to` paths and an optional `run`. This replaces any record at the destination.                                     |
| `assign`    | Attach a `file` to a `run`.                                                                                                                                                        |
| `remove`    | Remove a `file` record. Cloud removes the run if it has no files left.                                                                                                             |
| `removeRun` | Remove a run and all its file records. Pass the run ID as a string in `run`.                                                                                                       |

All fields in `details` are optional. Use a timestamp with a UTC offset for `start`, seconds for `duration`, strings for `event` and `match`, a positive integer for `team`, and booleans for `auto` and `teleop`.

## Errors

Error responses include `statusCode`, `error`, `code`, and `message`.

| Status | Code               | What to check                                                  |
| ------ | ------------------ | -------------------------------------------------------------- |
| 400    | `E_VALIDATION`     | Check `message` for invalid values or unknown fields.          |
| 401    | `E_UNAUTHORIZED`   | Read the current key from storage and check the bearer header. |
| 500    | `E_INTERNAL_ERROR` | Check which changes took effect before retrying.               |
