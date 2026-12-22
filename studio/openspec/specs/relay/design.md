# DogLog Relay design

## Connection path

The sharing window follows the persistent robot identity on its direct robot-code NetworkTables connection. It advertises only a matching enabled link from the signed-in team's directory. The dashboard connection can point elsewhere, so it cannot establish this identity. This identifies a linked robot by its published ID. It does not authenticate the robot hardware or detect an official field.

Cloud handles discovery, authorization and signaling. The viewer requests one provider, which accepts before the viewer sends an offer. Both peers gather candidates before sending their descriptions. When the team uses a secret, its codec protects each description, including the transport fingerprint, in the context of the link, pair, direction and route. Otherwise Cloud can read the descriptions and the peers trust Cloud to deliver them intact.

A reliable ordered WebRTC data channel carries the encrypted stream. Try direct candidates first. When direct negotiation fails after an answer, both clients can obtain TURN credentials and retry with relay candidates only. Renegotiate after nine minutes and keep the old channel until the replacement opens.

## Telemetry and load

Each viewer adds an upload stream. Studio uses the existing NetworkTables client and its shared connection where available. It subscribes on demand and forwards the current catalog, latest values and subsequent changes. MessagePack batches preserve robot time. The sender coalesces updates under pressure and drops a stalled connection. Viewer messages contain timing and subscription priorities. There is no forwarding path for arbitrary NetworkTables requests or writes.

The viewer adapts the stream to Studio's read-only live source. Local recording and export use that source. Windows with the same membership, key epoch and link can elect one receiver with a Web Lock and share updates through a BroadcastChannel. Other runtimes can open independent connections. Background suspension and network changes can leave gaps. There is no history service or backfill.

## Lifetimes and failure

Peers refresh a 30-second lease every 10 seconds. Cloud checks membership, link access, protocol version and key epoch. Losing the Cloud connection starts a 30-second grace period for existing sessions. Reopening a socket alone cannot extend it. Known revocation closes affected streams immediately. A pause withdraws this device's offer without changing the team's link or other devices.

Select the least busy compatible provider. After failure, try the remaining providers before repeating one. Backoff grows from one to 30 seconds. Keep the same live source and viewing intent until the user disconnects, replaces it or loses access.

Cloud stores active peer and pair records, including signaling, until cleanup. It counts successful sessions once using a random session ID, checking hourly to discard IDs after their connections end. Long outages can therefore count a resumed session again. The durable total contains no account, robot or team breakdown.

## Operation and rollout

Deploy the additive Cloud schema and functions and the Worker route before enabling updated clients. Older clients omit Relay and need no dashboard protocol change. Missing Relay settings on existing links mean enabled.

The Worker needs server-side `TURN_KEY_ID` and `TURN_API_TOKEN` plus the existing dashboard sync signing secret. It verifies a one-use ticket, applies the platform rate limiter (30 requests per account per minute per location), and checks current authorization again at redemption. Credentials last ten minutes. Missing credentials leave direct sessions available.

A modified client can reuse issued credentials for other traffic during their lifetime. A pair of cooperating accounts can simulate failed negotiation. The limiter controls issuance, not transferred bytes. Use provider billing alerts where available. There is no custom quota, viewer cap or automatic spending cutoff.

Before release, test with two signed-in devices and a linked robot. Verify direct delivery, block direct connectivity and check TURN fallback and renewal, then pause, revoke access and export the recording. Check that disabling TURN leaves direct viewing available. Review the privacy policy and release date before publishing.

To reproduce a renewal race, delay delivery of the replacement data channel's open event by 250 ms on the sharing device. Let the viewer switch first and close the old channel. Verify that the replacement finishes opening on both peers, the same Cloud connection stays active and new samples reach the recording. Check the selected candidate pair in WebRTC stats on both sides to confirm that traffic uses TURN.
