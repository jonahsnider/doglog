# Changelog

## [2026.10.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.9.0...studio-v2026.10.0) (2027-01-02)


### Features

* **studio:** download desktop updates in the background and install on quit ([a16da40](https://github.com/jonahsnider/doglog/commit/a16da4014bcab8e7b1eb84470b87387b42cead0e))
* **studio:** let extension commands offer a choice of variations ([e82c55c](https://github.com/jonahsnider/doglog/commit/e82c55c5d2e0da74235b49d1b37f803df36608db))
* **studio:** let extensions add fields and draw shapes on embedded fields ([e046f39](https://github.com/jonahsnider/doglog/commit/e046f398979c37c9b86b7f5ce3b9098970f3081b))
* **studio:** let extensions launch simulators and agents and extensions watch them ([2cefa9b](https://github.com/jonahsnider/doglog/commit/2cefa9b7c708fc675eb2083afcae34795177c483))
* **studio:** match field views to videos with one press, and find smaller AprilTags ([bc9fef9](https://github.com/jonahsnider/doglog/commit/bc9fef961451fc6bf7122f6c0841d4276d70852e))
* **studio:** play simulator rumble on assigned gamepads ([e15bd11](https://github.com/jonahsnider/doglog/commit/e15bd11aa10657ee9278de0c5a8418017a78a101))
* **studio:** report field clicks and overlay drags to extensions ([cde46b2](https://github.com/jonahsnider/doglog/commit/cde46b299b40b0190cc59aff727afc8861237be4))
* **studio:** save live recordings as compressed WPILOG files ([#1040](https://github.com/jonahsnider/doglog/issues/1040)) ([809b3cd](https://github.com/jonahsnider/doglog/commit/809b3cd74e246ece69da902d0da0cf5767ba4238))
* **studio:** show the sidebar's command palette button only on tablets ([ca23ea7](https://github.com/jonahsnider/doglog/commit/ca23ea7814f46a937de008febd4dc418ca94a3d5))
* **studio:** ungroup folders, and press Backspace in a menu to close or ungroup ([a0b3c29](https://github.com/jonahsnider/doglog/commit/a0b3c29568a1ecb789d3550d027d62e4a3995e46))


### Bug Fixes

* **studio:** bring new windows opened by the doglog CLI to the foreground ([eec05f9](https://github.com/jonahsnider/doglog/commit/eec05f9634e95201e6055d17dd7043cb269a7444))
* **studio:** follow Gradle projectDir mappings when starting robot simulations ([42c90b4](https://github.com/jonahsnider/doglog/commit/42c90b47f4f08bebc4f3c26fe78d0bc8e03ab3b5))
* **studio:** keep live data advancing when accelerated simulation reconnects ([59ece8e](https://github.com/jonahsnider/doglog/commit/59ece8ee9837475c5f56731d48615b40c28a638b))
* **studio:** keep the timeline's place while restoring a live session on desktop ([7457a6e](https://github.com/jonahsnider/doglog/commit/7457a6eb93f9ce5bd93272a6cac8f3ea36eb9d2e))
* **studio:** play videos inside the widget on iPhone ([23fc298](https://github.com/jonahsnider/doglog/commit/23fc298b4bf8d525f7a844cc16404395a248c668))
* **studio:** prevent dark lines during 2D field playback on macOS ([3a6da1c](https://github.com/jonahsnider/doglog/commit/3a6da1c5adb0c8fab52f90cb579f4d5c07828418))
* **studio:** register as an alternate viewer for .zst files on macOS ([e0ee321](https://github.com/jonahsnider/doglog/commit/e0ee32125e92ca4eeb2b5643f21d6f9b5f9180ea))
* **studio:** shorten installed app labels to DogLog ([2ae48b9](https://github.com/jonahsnider/doglog/commit/2ae48b9f4a619b45d4a8edb9dc6a83857ba1d81b))
* **studio:** show a video's frame on phones before it's played ([0f13b7c](https://github.com/jonahsnider/doglog/commit/0f13b7cfb80242f03b6c5e24cdc07108e7f7e20e))
* **studio:** slide Settings along with the update row in the sidebar ([4a395e7](https://github.com/jonahsnider/doglog/commit/4a395e7511bdcc38e117872808c2b95aedb9515c))
* **studio:** unify recording handling across Studio, Systemcore and Cloud ([#1049](https://github.com/jonahsnider/doglog/issues/1049)) ([80f38ea](https://github.com/jonahsnider/doglog/commit/80f38ea396e056d0e9c8b0b7c0960742c6653458))
* **studio:** unlock the saved dashboard from the locked toast in the mobile apps ([c4284f0](https://github.com/jonahsnider/doglog/commit/c4284f057da5368ed02ace0a6143af4123ddb949))
* **studio:** wait for field images and robot models in dashboard exports ([95c612f](https://github.com/jonahsnider/doglog/commit/95c612fc1869ff0de00e6bee7633fb7baec38eb3))

## [2026.9.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.8.0...studio-v2026.9.0) (2026-12-31)


### Features

* **cloud:** authorize team membership through OpenID Connect ([3d452e7](https://github.com/jonahsnider/doglog/commit/3d452e76350e0600fc4fb516e43c410e0cd236df))
* **cloud:** include team names and default numbers in PostHog groups ([9f00f80](https://github.com/jonahsnider/doglog/commit/9f00f8073f896ac449e5c287922c0b9313608a99))
* **cloud:** let team admins configure and test SSO in Studio ([7ca0e56](https://github.com/jonahsnider/doglog/commit/7ca0e56226a2553c48cbc3c37e29fe38835803ff))
* **cloud:** publish MCP server discovery on all three DogLog domains ([e8d1830](https://github.com/jonahsnider/doglog/commit/e8d1830cfe55c62a65370607661fce66254bbe26))
* **formula:** round in the input unit and support decimal places ([cd362bb](https://github.com/jonahsnider/doglog/commit/cd362bb6adce1e4d0b98956405e0257e5fe33eca))
* **studio:** add Android dashboard reorder mode and drag-to-share on mobile ([d4a2c6d](https://github.com/jonahsnider/doglog/commit/d4a2c6dffc045bb889822e81e757e8335e92ba5a))
* **studio:** add display names to MCP tools ([b113fca](https://github.com/jonahsnider/doglog/commit/b113fcaca7f0d6186b46f545f00c595368cd58e9))
* **studio:** add native iPad menus and keyboard shortcuts ([424224f](https://github.com/jonahsnider/doglog/commit/424224f83d511804c57f3966ff563f408dc9a5c2))
* **studio:** add Open recent to the command palette ([f3f57b0](https://github.com/jonahsnider/doglog/commit/f3f57b039a075f75b123b70310927fdb0fc44469))
* **studio:** advertise the Studio icon on both MCP servers ([21e638b](https://github.com/jonahsnider/doglog/commit/21e638b6f4c88a9f209add3f4821adb85f282408))
* **studio:** align dashboards, playback, team logs and settings across platforms ([#1008](https://github.com/jonahsnider/doglog/issues/1008)) ([f6056e2](https://github.com/jonahsnider/doglog/commit/f6056e2c88a9215c39dbaf8b4e985672d60ab520))
* **studio:** align match codes before event names in run lists ([391a177](https://github.com/jonahsnider/doglog/commit/391a17734a2302afa4224779a7d8ed6c74cfc890))
* **studio:** align mobile navigation, widget controls and playback ([462642b](https://github.com/jonahsnider/doglog/commit/462642b00e077a01379393329c7a036624c39f51))
* **studio:** animate widget legend collapse and expansion ([1ee2423](https://github.com/jonahsnider/doglog/commit/1ee2423501d1afbc7cc0058ddee89823d64796be))
* **studio:** build a native Android app and align mobile dashboard workflows ([8ffb7df](https://github.com/jonahsnider/doglog/commit/8ffb7dfd99f0752d605cf179186e0ffdfcbc6e95))
* **studio:** collapse widget legends and remember each choice locally ([b33c904](https://github.com/jonahsnider/doglog/commit/b33c904a8a0dd2e7d80e6aafc8d34f6cff44e054))
* **studio:** discover and switch between simulator sessions ([6d5054b](https://github.com/jonahsnider/doglog/commit/6d5054be81416a42901de39b8b92312b067f5851))
* **studio:** download web updates in the background without a toast ([7bb1ea4](https://github.com/jonahsnider/doglog/commit/7bb1ea45b82ba4e705f010072bdc08b3bec3bf3b))
* **studio:** drag dashboards into and out of folders on mobile ([01722dc](https://github.com/jonahsnider/doglog/commit/01722dc0d45d76ff0b189dfdc0b8c2dd097deea7))
* **studio:** draw anything on the field as a ghost and pick robot models from one menu ([ae49603](https://github.com/jonahsnider/doglog/commit/ae49603cb9d9edeff9a50085e088b4f4bcd41dab))
* **studio:** extend the SDK with data processing, visualizations, commands and pages ([c81b531](https://github.com/jonahsnider/doglog/commit/c81b5312fc918453b8615bb9b7aa01a13a9e6379))
* **studio:** follow robot rotation and arrange driver stations by field position ([70cfd73](https://github.com/jonahsnider/doglog/commit/70cfd73ba0aa441fea5acc525001079ab40cdfc1))
* **studio:** group runs by recency across platforms ([08503a2](https://github.com/jonahsnider/doglog/commit/08503a2bae342c8fdfb9dd66a0fb5c4b00c6dbec))
* **studio:** group scheduler lanes and show command names and run IDs in bands ([b1fa13b](https://github.com/jonahsnider/doglog/commit/b1fa13b379f1f7df2c8c6d07ae374ff6b8df55c6))
* **studio:** import and edit robot projects in Firefox and Safari ([02c9d93](https://github.com/jonahsnider/doglog/commit/02c9d933cce2de52b08039d7423a189e508e461a))
* **studio:** keep section titles in view while scrolling settings ([592e805](https://github.com/jonahsnider/doglog/commit/592e805ed6aa2808d13a0fe45f8aebdb9452b921))
* **studio:** make mobile pane and drawer swipes interactive ([514ae8d](https://github.com/jonahsnider/doglog/commit/514ae8d0c756eebc87c712c6197eabd28c7cc55a))
* **studio:** match iOS source names and actions on Android and add log reordering ([3bdb66e](https://github.com/jonahsnider/doglog/commit/3bdb66ee05b70a7ccef575c7872127d3b8b004fc))
* **studio:** morph log loading progress into the timeline ([8983edd](https://github.com/jonahsnider/doglog/commit/8983edd9cdeb43152b46bf2e2db16e9d9d42f8e5))
* **studio:** notify clients when a release is published ([6c7a777](https://github.com/jonahsnider/doglog/commit/6c7a777135ff4d2a3c65a6817f224b8bb1c76cff))
* **studio:** open recent logs from the mobile source menu ([a891233](https://github.com/jonahsnider/doglog/commit/a891233d6e16c48251266299628b33fff525ed26))
* **studio:** open team invites and device links directly in the app ([65039c2](https://github.com/jonahsnider/doglog/commit/65039c24e81c1433ad549e835f3cdd686075b471))
* **studio:** open Zstd-compressed WPILOG files ([23f1319](https://github.com/jonahsnider/doglog/commit/23f1319eee0391537a13559699209454b408fde7))
* **studio:** play embedded WPILOG camera frames on the timeline ([ce45545](https://github.com/jonahsnider/doglog/commit/ce45545bbda38c9ff40af6a81623a27ec7488045))
* **studio:** redesign run lists across platforms ([b42a3db](https://github.com/jonahsnider/doglog/commit/b42a3dbf29ac66e3e89061e7d6023d887a369db3))
* **studio:** refresh robot projects when their files change ([1534ed4](https://github.com/jonahsnider/doglog/commit/1534ed447fc574a186c7f5f3c4d3a6dd4bef1fff))
* **studio:** remember entry types for editing widgets without a source ([b4892c7](https://github.com/jonahsnider/doglog/commit/b4892c725104118d76e16f211f24af339e0808a9))
* **studio:** remember simulator mode and autonomous selections ([c678be7](https://github.com/jonahsnider/doglog/commit/c678be77ddae1cb25164991bc16bf5c7ac12ff3f))
* **studio:** report iOS and Android crashes to Sentry ([e000b3c](https://github.com/jonahsnider/doglog/commit/e000b3c98083c25076acfd5a4552940cf302ca88))
* **studio:** reveal widget entries in the entry browser ([5345f69](https://github.com/jonahsnider/doglog/commit/5345f694f5e30b6fb554def0b74c7eab003ca565))
* **studio:** review video uploads in bulk and search runs when linking ([51169f0](https://github.com/jonahsnider/doglog/commit/51169f020896ff1e864a79f9d0b71e72aa8d8b50))
* **studio:** share widget rendering, robot models, commands and resources with extensions ([eed559e](https://github.com/jonahsnider/doglog/commit/eed559e4291495604753202a51dc80b5a4246744))
* **studio:** show a toast when extensions update automatically ([6695128](https://github.com/jonahsnider/doglog/commit/66951285e838465e1ba45575338889d247af0db4))
* **studio:** show friendly log names and simplify the source list on iOS ([5be4de9](https://github.com/jonahsnider/doglog/commit/5be4de97c4657e33a9b974c91f49a2e4e93461d0))
* **studio:** show legend entries in the browser on read-only dashboards ([62e543e](https://github.com/jonahsnider/doglog/commit/62e543e8276ce7899c428a8d224eabe0e6b2a343))
* **studio:** show value changes from the pinned graph cursor ([06f5242](https://github.com/jonahsnider/doglog/commit/06f52423087759bafc40d1bc8911985582257aaa))
* **studio:** show widget headers in native controls on iPad and Android tablets ([96a7d4d](https://github.com/jonahsnider/doglog/commit/96a7d4d2de0e659f73d00f55701e0ac56140b46c))
* **studio:** show widget options in native controls on iOS and Android ([5e2c060](https://github.com/jonahsnider/doglog/commit/5e2c060c81e1dee17af4f4e75e92dcb52bda6304))
* **studio:** simplify mobile log opening and remove the bundled sample ([5be7f5a](https://github.com/jonahsnider/doglog/commit/5be7f5a7b4aae2eb2820cc9a3468864084b138ca))
* **studio:** simplify recent runs and group run history by day ([df40650](https://github.com/jonahsnider/doglog/commit/df406503b91f1abbde347dfa18faf662536e504c))
* **studio:** slide panes when zooming on iPad and Android tablets ([e639349](https://github.com/jonahsnider/doglog/commit/e639349ed4fb8a7b42b9d7bf214228cfe707b684))
* **studio:** streamline mobile dashboards, entry selection and log transfers ([6da0ed3](https://github.com/jonahsnider/doglog/commit/6da0ed3fd8e02522899fd12989d3fcf39d4666f4))
* **studio:** suggest runs for screen recordings and group camera counts ([d65b0eb](https://github.com/jonahsnider/doglog/commit/d65b0eb6eec1f8e263f291ba5f5375faa558687c))
* **studio:** support PyKit live topics and bind robot console output by default ([c60d9dc](https://github.com/jonahsnider/doglog/commit/c60d9dc4b4d57b7af7ca573c07773a2e18adf549))
* **studio:** tune NetworkTables topics marked as mutable ([c3a0470](https://github.com/jonahsnider/doglog/commit/c3a0470e66313b1e598ece5a5d8d7db17106dbbe))
* **studio:** upload logs and provide Relay directly from Systemcore ([b9983f1](https://github.com/jonahsnider/doglog/commit/b9983f1b1d57e3687f55b7c66580253912fc0415))


### Bug Fixes

* **studio:** align dashboard icons and long-press actions across platforms ([6df05aa](https://github.com/jonahsnider/doglog/commit/6df05aa12df64fc8ee6d92303bd29d10cbaa867a))
* **studio:** align native iPad tabs and dashboard controls in landscape ([7311994](https://github.com/jonahsnider/doglog/commit/7311994d203f58f099da615dddb1a8a88e81b4bb))
* **studio:** animate iOS dashboard folders expanding and collapsing ([7f3f249](https://github.com/jonahsnider/doglog/commit/7f3f24934757fad0b130617bedb68cb627c938cc))
* **studio:** apply settings changes on iOS while no log is open ([42e033f](https://github.com/jonahsnider/doglog/commit/42e033f4f9495fd4fc044a084c52b87a8655a7b2))
* **studio:** avoid out-of-memory crashes on large mobile downloads ([8af0f5a](https://github.com/jonahsnider/doglog/commit/8af0f5a4e2ada8fbd0d4584d9014002d7e0aa178))
* **studio:** browse team logs one folder at a time on iOS ([4f6a9e2](https://github.com/jonahsnider/doglog/commit/4f6a9e2860c1b395f87d71d392d61435b898e19a))
* **studio:** clarify sharing permissions and trim repetitive copy ([533f6cf](https://github.com/jonahsnider/doglog/commit/533f6cf4c30eda32b7bab249ccc73f9959c0a535))
* **studio:** close a folder's bottom gap along with its rows ([3834e3e](https://github.com/jonahsnider/doglog/commit/3834e3e0ae430e892f06005eafa7651b5784eb4c))
* **studio:** describe every top-level MCP tool parameter ([#1031](https://github.com/jonahsnider/doglog/issues/1031)) ([f22fe97](https://github.com/jonahsnider/doglog/commit/f22fe973a8fc8d9fcea168c2cf130133688d0920))
* **studio:** disable the 2D/3D toggle on locked dashboards ([dab6fc6](https://github.com/jonahsnider/doglog/commit/dab6fc6fb2df4a16b352bec3638c82877ecbb136))
* **studio:** fade in dashboard rows as space opens up ([4eefde8](https://github.com/jonahsnider/doglog/commit/4eefde81fabb5cbd82d3d941b06cbe3f90ba3fba))
* **studio:** fade in field legends on initial load ([351ba9e](https://github.com/jonahsnider/doglog/commit/351ba9e5d0e76b2c565bbd4ea38f54d7942eeb7d))
* **studio:** fade in the legend's entry count as its rows collapse ([8590364](https://github.com/jonahsnider/doglog/commit/859036403dfeb5c0c2a4b34884ecaae5d73f98f4))
* **studio:** fade in the simulator's status as its row expands ([dd66e4a](https://github.com/jonahsnider/doglog/commit/dd66e4a6ade467741566c06874da422c889db9d1))
* **studio:** fade scrollable lists and keep focused rows visible ([afe8602](https://github.com/jonahsnider/doglog/commit/afe8602f715135b495221dc14f2eb45d3b6b368a))
* **studio:** follow the robot pose drawn on the 3D field ([cdfb43e](https://github.com/jonahsnider/doglog/commit/cdfb43eea9e1be4f0b91c992cb42b7397d5083b7))
* **studio:** give run names more space and animate the status column ([705b62a](https://github.com/jonahsnider/doglog/commit/705b62a17d81c2341cf79e66620e86eb855b2903))
* **studio:** hide computed entries in Android dashboard list menus ([1587ba5](https://github.com/jonahsnider/doglog/commit/1587ba54e77ff27e5db3243a60694edab43cdfc9))
* **studio:** hide dashboard editing commands in read-only embeds ([2c22ac9](https://github.com/jonahsnider/doglog/commit/2c22ac9bf80530283ad6d6d65ec827fd5c7e0379))
* **studio:** hide HTTPS in sharing previews and copy the full URL ([23fc6c2](https://github.com/jonahsnider/doglog/commit/23fc6c2e2a8d8393eaeac0ab4a1eafda5dcbf4b9))
* **studio:** hide tablet shortcuts until a hardware keyboard connects ([fd16d9f](https://github.com/jonahsnider/doglog/commit/fd16d9fa16e9d36b3af76b7c2554b33f02df4867))
* **studio:** hide the camera follow badge while the field is idle ([dc0edc8](https://github.com/jonahsnider/doglog/commit/dc0edc83dfa5695fdc8a56705e03719e86e91f1e))
* **studio:** hide the WebKit focus outline around the Sources section ([653feee](https://github.com/jonahsnider/doglog/commit/653feeeadacac711a8effca9d9ecc3bb668d8bab))
* **studio:** hide the WebSocket scheme in remote simulator labels ([c91234e](https://github.com/jonahsnider/doglog/commit/c91234e5589d57ca25d15e74160e91e60683af7d))
* **studio:** highlight mobile dashboards only in split view ([01dcc3b](https://github.com/jonahsnider/doglog/commit/01dcc3ba5c802570b098cb59a99936cf0f945b34))
* **studio:** keep 3D views working after zooming another pane on tablets ([61057fd](https://github.com/jonahsnider/doglog/commit/61057fdb4c76b7fc74e181b5a8577360616c31c1))
* **studio:** keep decimal places and digits steady in the Value widget ([5bee246](https://github.com/jonahsnider/doglog/commit/5bee24660a25280ff64b34c758efd90021e39c63))
* **studio:** keep driver stations in a fixed red-first grid ([2f6b3c8](https://github.com/jonahsnider/doglog/commit/2f6b3c8fc09563071aed69680e2f2d2e80bc292f))
* **studio:** keep future NetworkTables timestamps from stretching live sessions ([d56ef22](https://github.com/jonahsnider/doglog/commit/d56ef2201bbe91404d3630743d49f63f71c23a79))
* **studio:** keep legend dots muted when hiding entries with no data ([9b15e2b](https://github.com/jonahsnider/doglog/commit/9b15e2b6625312cf625569aa5f1fdfce5f0f5fb4))
* **studio:** keep MCP data loaded when switching agent tabs ([c92a36c](https://github.com/jonahsnider/doglog/commit/c92a36c82fa5e15ef9a5104990f979693aa37093))
* **studio:** keep simulator discovery and dialogs out of web builds ([ac0dc9e](https://github.com/jonahsnider/doglog/commit/ac0dc9e22716737d01d8a9ed0657740de21afb4c))
* **studio:** keep the DogLog theme when joining Team 581 ([029994a](https://github.com/jonahsnider/doglog/commit/029994a3f194a168b4d6bbc8d397527a827ed0f7))
* **studio:** keep the iOS minimap on the selected pane after dragging ([bdb582c](https://github.com/jonahsnider/doglog/commit/bdb582cd49ec8f6b0f39ad9370173896bff761ad))
* **studio:** keep the zoomed pane in the mobile apps when their other web view saves ([2940a00](https://github.com/jonahsnider/doglog/commit/2940a002708292bfbd5c01deef81ac2e920ef4e0))
* **studio:** keep timeline alerts and the playhead inside the track after switching sources ([24fc554](https://github.com/jonahsnider/doglog/commit/24fc554bf38d7b02387cb405a0c7415c0729234c))
* **studio:** keep viewer avatars visible when hovering dashboards in the sidebar ([8e9048a](https://github.com/jonahsnider/doglog/commit/8e9048afa5b4d920d9f793a676a4057e44a24ab3))
* **studio:** load Cloud fetching on demand and wait for SDK notifications in tests ([dcd1e6e](https://github.com/jonahsnider/doglog/commit/dcd1e6e4a1cb0f5e5f085ff21ae5d83de13f7f65))
* **studio:** make zooming a pane work in split view on iPad and Android tablets ([49a8caa](https://github.com/jonahsnider/doglog/commit/49a8caa637e7c42589305f17ec18b572a3b58d88))
* **studio:** morph log loading progress into the timeline without a pause ([a3d12fe](https://github.com/jonahsnider/doglog/commit/a3d12fef5c102be0c3f30bd0d183d9c17a08a453))
* **studio:** open cached mobile dashboards while widgets load ([3827d48](https://github.com/jonahsnider/doglog/commit/3827d48e4987edb54f023238e0ada829c0532c12))
* **studio:** preserve remembered entry types across tabs ([9c9bed2](https://github.com/jonahsnider/doglog/commit/9c9bed21019b7461fb394ef2d5c26061fd65a4c0))
* **studio:** prevent adjacent legend buttons from overlapping ([e813b9f](https://github.com/jonahsnider/doglog/commit/e813b9f9a5e83047182ac208816a8997483a3a22))
* **studio:** prevent Cloud layout shift while SSO settings load ([6741aea](https://github.com/jonahsnider/doglog/commit/6741aea561e01b25792013d3cedd54b926fea80a))
* **studio:** prevent drag selection on histograms with fewer than two bins ([ee7a923](https://github.com/jonahsnider/doglog/commit/ee7a9230cd248bc20dffca6d208c0a8f7f785164))
* **studio:** prevent duplicate widget saves after overlapping mobile dashboard loads ([3f100a8](https://github.com/jonahsnider/doglog/commit/3f100a8a52f29cab614a557049abb77855a57f83))
* **studio:** recover from startup failures and report unreadable logs ([ed205f9](https://github.com/jonahsnider/doglog/commit/ed205f9208cbb89c7e52846331578b3dee4596c9))
* **studio:** remove Browse entries from the iOS dashboard list ([9eb50ad](https://github.com/jonahsnider/doglog/commit/9eb50ad2ca50ad33bc976bbebf52f235e1351bac))
* **studio:** render commands and technical literals as inline code ([3b3722b](https://github.com/jonahsnider/doglog/commit/3b3722b7d8f16fb9e7ad083082057344f9066cf1))
* **studio:** render visible widgets during mobile pane swipes ([74bf9a6](https://github.com/jonahsnider/doglog/commit/74bf9a6f3d1fd7aef3ec3cf3107e9e7360a86f19))
* **studio:** require all four MCP hints on every tool ([8cd3ec1](https://github.com/jonahsnider/doglog/commit/8cd3ec1e52153273552a50825768424ba5ed4cf9))
* **studio:** rescale graph axes while hidden lines fade out ([2a2f441](https://github.com/jonahsnider/doglog/commit/2a2f44105662bdd6355b0f19cd6a6d6477e06b58))
* **studio:** restore window state and request focus after Windows updates ([2b614c7](https://github.com/jonahsnider/doglog/commit/2b614c72651ac731e5c7ffccf8f6042282c80990))
* **studio:** round Android minimap tiles and animate the pane highlight ([91eb8f8](https://github.com/jonahsnider/doglog/commit/91eb8f8b2249878cb6c8e53f974b069a993bbe3e))
* **studio:** select download settings values on focus ([ecc1122](https://github.com/jonahsnider/doglog/commit/ecc112284878506f36d4b4a5886f2522f3cc7389))
* **studio:** separate panes clearly in split view on iPad and Android tablets ([74ec459](https://github.com/jonahsnider/doglog/commit/74ec459bf291f278d7602956be0b1c0c215f78f9))
* **studio:** show local dashboards while mobile apps start ([fecf3e0](https://github.com/jonahsnider/doglog/commit/fecf3e0831e82f241adea2eae73ecdaf34f69db8))
* **studio:** show the timeline when starting the simulator ([a278700](https://github.com/jonahsnider/doglog/commit/a278700fdb50303b2f515f79cfc5e6b373c746af))
* **studio:** sort team files and folders in descending numeric order ([1242ce6](https://github.com/jonahsnider/doglog/commit/1242ce698a5e083f5530672de9b1943f42b812f6))
* **studio:** stop editing entries when a dashboard locks ([c48b6ff](https://github.com/jonahsnider/doglog/commit/c48b6ffe181d4572d0a1b2df784e61dec86331ce))
* **studio:** suggest clearer names for dashboards with field and robot widgets ([66e5a0f](https://github.com/jonahsnider/doglog/commit/66e5a0f44144bee269e18ef57aa091c1e245cc6b))
* **studio:** tighten iOS list spacing and preserve row tap targets ([65f6474](https://github.com/jonahsnider/doglog/commit/65f6474463a00a5badfe3431d4811f7afb7e4cd8))
* **studio:** update automatic widget options as data arrives ([b6663e7](https://github.com/jonahsnider/doglog/commit/b6663e752103fe4505db8b21bf74e579191502da))
* **studio:** update values at the cursor when new samples arrive ([e0949a9](https://github.com/jonahsnider/doglog/commit/e0949a9116f0272211d7440ce2624944b505e41c))
* **studio:** update values beside formulas without recalculating the preview ([b34121b](https://github.com/jonahsnider/doglog/commit/b34121b8b6cc1a9717f52310c076f1a144e13e47))
* **studio:** use parentheses for metadata qualifiers ([3c34382](https://github.com/jonahsnider/doglog/commit/3c343825083a1e57b872ed45b2aeaa343eb0b1b3))
* **studio:** use theme colors consistently for legends, avatars and overlays ([d6e4adf](https://github.com/jonahsnider/doglog/commit/d6e4adf76d37b1fbe49860922e95b6c805e3f0b5))


### Performance Improvements

* **studio:** keep live struct history packed and decode on demand ([bcf2f4b](https://github.com/jonahsnider/doglog/commit/bcf2f4bff98ca83829c07640659b7b1221c0a1ad))
* **studio:** limit style recalculation during list resizing, sidebar peeks and pane swipes ([ef9282f](https://github.com/jonahsnider/doglog/commit/ef9282f6c738fe6ab33a9ebfe2e7b4efa12df94e))
* **studio:** show the desktop shell before the app bundle loads ([3e9f72c](https://github.com/jonahsnider/doglog/commit/3e9f72cf559a3019e3f868d1deed655e9f56a4e2))

## [2026.8.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.7.0...studio-v2026.8.0) (2026-12-24)


### Features

* **studio:** announce Relay, extensions and 3D field measurements ([d8070de](https://github.com/jonahsnider/doglog/commit/d8070decea6bd22b7ecaf87e9347cf5b49f34514))
* **studio:** distribute managed extensions to enrolled Cloud teams ([08b7f21](https://github.com/jonahsnider/doglog/commit/08b7f2169dd7a2af15114ba0b9d6062a526732c9))
* **studio:** link web and local file URLs in console messages ([ecf003a](https://github.com/jonahsnider/doglog/commit/ecf003a7f274cb8eb8c5f4bfd91d8157e7ae6b87)), refs [#819](https://github.com/jonahsnider/doglog/issues/819)
* **studio:** make tuning groups collapsible ([fa76a7d](https://github.com/jonahsnider/doglog/commit/fa76a7df48da3dc680e0d7b98b3d612955ecc063))
* **studio:** measure distances between field landmarks and logged positions in 2D and 3D ([5ed6b20](https://github.com/jonahsnider/doglog/commit/5ed6b2069e59b5510d33cb91254910954a8af49d))
* **studio:** preview mobile and desktop dashboards in the theme picker ([2d26a2e](https://github.com/jonahsnider/doglog/commit/2d26a2e0928a3c1c8ca0f41c114d761a2ee36dd4))
* **studio:** select, copy and undo field annotations ([8737d54](https://github.com/jonahsnider/doglog/commit/8737d54a22587a0fc22de91ad71a17d67c671a29))
* **studio:** share live robot data with teammates through DogLog Relay ([51ead2e](https://github.com/jonahsnider/doglog/commit/51ead2ea0894b292fa50c27a9b347c58b977cfad))
* **studio:** show resize grips on hover and keyboard focus ([4ed43d9](https://github.com/jonahsnider/doglog/commit/4ed43d948bb619e50907a1b3ee43459a70de9fa9))
* **studio:** support custom dashboard widgets and team extensions ([2fae204](https://github.com/jonahsnider/doglog/commit/2fae2042438c021d9162e721ac2be2cc73a593c3))
* **studio:** support custom log formats through extensions ([c61ef98](https://github.com/jonahsnider/doglog/commit/c61ef9888e8ce9af65b0aa85174734a651de2ee5))
* **studio:** tune live robot values in dashboard widgets ([527c9b0](https://github.com/jonahsnider/doglog/commit/527c9b0c56321762176ff662f277cc9e40b9f827))


### Bug Fixes

* **studio:** align scene control labels with shortcut hints ([087cc7e](https://github.com/jonahsnider/doglog/commit/087cc7e419ce328c4a4e1ab4516792f245684fc4))
* **studio:** align simulator settings headings and simplify practice timing ([92491b6](https://github.com/jonahsnider/doglog/commit/92491b6b387b25ae3b69d39c70d6a7ee88353d69))
* **studio:** align the Extensions breadcrumb with the Settings heading ([b26b3b5](https://github.com/jonahsnider/doglog/commit/b26b3b54aa83eafc016c9b329bfcbde2a46e499c))
* **studio:** animate dashboard folder carets ([31ba345](https://github.com/jonahsnider/doglog/commit/31ba345fbd4335f9935afb06ab7ea3dad8337635))
* **studio:** avoid flashing the welcome screen on iOS launch ([8513d4c](https://github.com/jonahsnider/doglog/commit/8513d4c2c22783c869e050407e623ab49f12f932))
* **studio:** balance text in the What's New card ([a851a3d](https://github.com/jonahsnider/doglog/commit/a851a3d1da9c2ba9a430a4a0ed9af46c112dc63b))
* **studio:** check simulator ports before launching Gradle ([c972aba](https://github.com/jonahsnider/doglog/commit/c972abad3cffe4d77787e9295c1a70519f6205f2))
* **studio:** decode nested struct schemas and recognize protobuf descriptors by type ([04afccd](https://github.com/jonahsnider/doglog/commit/04afccdec1cb8bfcbc44e4266fa3a6c929410f70))
* **studio:** fade dialogs and backdrops out together ([d690caf](https://github.com/jonahsnider/doglog/commit/d690caf052c82076ae57cefd7fef8790679f7e2c))
* **studio:** guard local stop and restart while connected to a remote simulator ([e28bdd6](https://github.com/jonahsnider/doglog/commit/e28bdd6687a33a3cef8c4eb49f1f06fdcb555805))
* **studio:** improve move and rotate handle visibility in the robot editor ([132fa08](https://github.com/jonahsnider/doglog/commit/132fa08232370ed4d159e9acaf7b5c55c7b6246d))
* **studio:** keep dashboard folder backgrounds continuous as rows expand and collapse ([b5ca154](https://github.com/jonahsnider/doglog/commit/b5ca1548088933f3fb98eaf43c427b495fcfe2df))
* **studio:** keep dashboard previews open when hovering between sidebar rows ([f63bf7a](https://github.com/jonahsnider/doglog/commit/f63bf7a7f25df1cec622bc926c6f2cbe57724992))
* **studio:** keep graph measurement labels readable on short selections ([b45f7da](https://github.com/jonahsnider/doglog/commit/b45f7da58ba312fbe1aa9c45f083a5eb865f2e0f))
* **studio:** keep the field camera pivot across orbit gestures ([f440579](https://github.com/jonahsnider/doglog/commit/f4405793c41d0b93907613bafb8b490f7ee8e621))
* **studio:** keep widget labels on one line in narrow two-column panes ([f02b899](https://github.com/jonahsnider/doglog/commit/f02b899452ee6c638995ce129578bdddf393bfa5))
* **studio:** match iOS widget picker order to web ([7e1ac9e](https://github.com/jonahsnider/doglog/commit/7e1ac9ec98b8bc9f69e277cfc237e9a2dcf1e74e))
* **studio:** match the Windows title bar to the selected theme ([bfd7095](https://github.com/jonahsnider/doglog/commit/bfd70956768d2f8ab17640d1ee37f34b08396de9))
* **studio:** preserve Windows user PATH during setup ([#910](https://github.com/jonahsnider/doglog/issues/910)) ([8317506](https://github.com/jonahsnider/doglog/commit/83175069218847ceb8bc6843c797510651b4365c))
* **studio:** recover samples before entry definitions in split WPILOG files ([29132e6](https://github.com/jonahsnider/doglog/commit/29132e6f8e8fbab50d008bdbfeaef3fa581f2944))
* **studio:** remove the 30-entry limit from the tuning pane ([e4e0559](https://github.com/jonahsnider/doglog/commit/e4e0559c60772da7d4cfd3d124f15175e8fccb76))
* **studio:** restore field views and robot following across tabs and restarts ([f77f025](https://github.com/jonahsnider/doglog/commit/f77f025db501a78df7d963684bab99222dec6c94))
* **studio:** restore side padding in iOS Cloud settings ([157e5b3](https://github.com/jonahsnider/doglog/commit/157e5b3ac790c68f6d47575bce71a3dced369bbf))
* **studio:** scale 3D camera zoom by scroll distance ([0a773ad](https://github.com/jonahsnider/doglog/commit/0a773ad34f54bc5e8a147796670da27c5419c522))
* **studio:** show live simulator inputs in controller widgets ([da86216](https://github.com/jonahsnider/doglog/commit/da862166c47a8455c25907f591937fba13bb581d))
* **studio:** shrink WebGL drawing buffers when 3D widgets close ([783bae4](https://github.com/jonahsnider/doglog/commit/783bae4f665a14f2be7fbc4b9e2e4207dd311844))
* **studio:** skip extension version checks on desktop prereleases ([8f208eb](https://github.com/jonahsnider/doglog/commit/8f208eb04a250ddbf3d301047c13e3b1f98e8b0d))
* **studio:** use Back for submenu navigation ([48d6b41](https://github.com/jonahsnider/doglog/commit/48d6b4190448e55213e8f15a61759efeadb0f679))
* **studio:** use native iOS pane controls and scroll while scrubbing ([ef73803](https://github.com/jonahsnider/doglog/commit/ef73803cc5ded4d369c534e998cbf1a426558767))


### Performance Improvements

* **studio:** adapt playback to macOS power settings and window visibility ([1fd97ac](https://github.com/jonahsnider/doglog/commit/1fd97ac81703d1e68e143b7a7dab7324fdd3881d))
* **studio:** isolate timeline cursor subscriptions ([4e84f60](https://github.com/jonahsnider/doglog/commit/4e84f6026b3fb16f874cb35f02762250ff332c2c))
* **studio:** move the timeline playhead and fill with transforms ([8073d8d](https://github.com/jonahsnider/doglog/commit/8073d8d632bf172e5ae838173a84ce4ba2df5b96))
* **studio:** refresh the playback clock at 30 Hz ([dd62a27](https://github.com/jonahsnider/doglog/commit/dd62a2756b97a06a4b41ba7245200c99bd1ee4db))
* **studio:** smooth pane transitions and reuse graph plots during layout changes ([0337ffa](https://github.com/jonahsnider/doglog/commit/0337ffa6fba088c22fad8b133aea871efbc47b58))
* **studio:** trim live history before decoding and keep restored structs packed ([f02503d](https://github.com/jonahsnider/doglog/commit/f02503d795a060457d41da58077ad278c9e2673a))

## [2026.7.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.6.0...studio-v2026.7.0) (2026-12-18)


### Features

* **studio:** add compact drivetrain, twist and 3D transform previews ([34fdf44](https://github.com/jonahsnider/doglog/commit/34fdf440e24b234c5fcf846b74daf862d4ebd9be))
* **studio:** support robot editor expressions and show exact fractions in Tuning ([2ff710d](https://github.com/jonahsnider/doglog/commit/2ff710de8e354a0fb19e5b957bbc3f8dd2a3149d))


### Bug Fixes

* **studio:** protect encryption keys across windows and clarify recovery ([9e2561f](https://github.com/jonahsnider/doglog/commit/9e2561f05a424a7c01f0114044bf6e2c40382c3a))
* **studio:** remove .hoot parsing and explain how to convert logs ([973721a](https://github.com/jonahsnider/doglog/commit/973721a7f82ee46245e62b6de69a3d50f21c40cb))

## [2026.6.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.5.0...studio-v2026.6.0) (2026-12-17)


### Features

* **studio:** add iOS log sync, camera feeds, deep links and iPad dashboards ([3e67e9c](https://github.com/jonahsnider/doglog/commit/3e67e9c3d858f7770408f0376c6644086ce4c037))
* **studio:** default colors to LEDs and module positions to Swerve ([209a187](https://github.com/jonahsnider/doglog/commit/209a18780125174329a15194a3bdbae7956219d2))
* **studio:** explain dashboard syncing for linked robots ([add0b6b](https://github.com/jonahsnider/doglog/commit/add0b6b9f3db3eb4399ee6a1f481baecc27ffd33))
* **studio:** open and sync REV logs ([67cb0c2](https://github.com/jonahsnider/doglog/commit/67cb0c25062e75c975ab2d7081bfe43fdca8ccbc))
* **studio:** remember robot connection approval in this browser ([e6d8e68](https://github.com/jonahsnider/doglog/commit/e6d8e68587d5e691206b2832e5b81d402260626b))
* **studio:** restart the simulator from the controls card or with F5 ([bb6dead](https://github.com/jonahsnider/doglog/commit/bb6dead8354b7c1cffb6fdabc72d4606b5f3e8b8))
* **studio:** suggest units and variables and show formula signatures ([a4283bf](https://github.com/jonahsnider/doglog/commit/a4283bfe4a9e44bb8179724d4b014c6ef1da0a39))
* **studio:** support frameless single-pane embeds ([bbaf603](https://github.com/jonahsnider/doglog/commit/bbaf6039c6c2e7fbd0061bc177a9dbfc282872d1))
* **studio:** support read-only team storage ([6e60998](https://github.com/jonahsnider/doglog/commit/6e60998134bfe270c62e24e4336214c4558cab20))


### Bug Fixes

* **studio:** abbreviate entry names in field follow, drop feedback, and pane menus ([37bc760](https://github.com/jonahsnider/doglog/commit/37bc76007f0a4dc70fc7c33ea98c3980e40f3c50))
* **studio:** center dropdown chevrons in narrow legends ([44fb7d8](https://github.com/jonahsnider/doglog/commit/44fb7d84ac0b55b061f98d51e97e8175678e649c))
* **studio:** center large robot models without overflowing the call stack ([456b023](https://github.com/jonahsnider/doglog/commit/456b023c79877a8831d600c6ea9171ab4e144862))
* **studio:** clean up graph observers before React clears the plot ([827b11b](https://github.com/jonahsnider/doglog/commit/827b11bcf3c7a5739a1c4a2d04585f4e4d960359))
* **studio:** clear pending connections when leaving Tuning ([eb5a56e](https://github.com/jonahsnider/doglog/commit/eb5a56ebe66e155ca693ec37a55d6d34e0cfdb5c))
* **studio:** exit cleanly when a CLI output pipe closes ([a3aab04](https://github.com/jonahsnider/doglog/commit/a3aab047acafb0767c3e932879139adc54191963))
* **studio:** hide Unlock dashboard in read-only embeds ([36d761d](https://github.com/jonahsnider/doglog/commit/36d761d3e5f908bceaa7cd9907a2915ffdfb35b8))
* **studio:** let users retry 3D views when WebGL is unavailable ([61503cc](https://github.com/jonahsnider/doglog/commit/61503ccc8393b3b64ac39d2f7fd198eb5e1b435e))
* **studio:** offer the file picker when recent log access fails ([2437b91](https://github.com/jonahsnider/doglog/commit/2437b9151dbdcb6ddd0bd441a0b083098ec55d81))
* **studio:** only register recent logs with the OS on desktop ([c760cf3](https://github.com/jonahsnider/doglog/commit/c760cf3bf5bb05285c31c9f827db58d652db0708))
* **studio:** recover trimmed ANSI colors and hide console cursor and erase commands ([b90376d](https://github.com/jonahsnider/doglog/commit/b90376d17c307aa151007270a3553f5b73e2c71b)), refs [#818](https://github.com/jonahsnider/doglog/issues/818)
* **studio:** remove duplicate padding from formula autocomplete tooltips ([d749be7](https://github.com/jonahsnider/doglog/commit/d749be75ebc82860ce1e3d5fe7c3af996c5d46e4))
* **studio:** restore browser OAuth after desktop sign-in ([d6a7dbf](https://github.com/jonahsnider/doglog/commit/d6a7dbf8bab6ecde66b532fabddc6805a8fb7b8c))
* **studio:** scroll clipped entry names without covering nearby rows ([b1ab64f](https://github.com/jonahsnider/doglog/commit/b1ab64f0e590bca0072eb8a3fd544290a66c3240)), refs [#815](https://github.com/jonahsnider/doglog/issues/815)
* **studio:** skip device name setup when the project module fails to preload ([d4368b2](https://github.com/jonahsnider/doglog/commit/d4368b296e30651d1876a1083cc6510d9ea6f958))
* **studio:** slide the update row down when sidebar actions hide ([ae67102](https://github.com/jonahsnider/doglog/commit/ae6710233f1b3d5158d9dff99b9003955e70224e))
* **studio:** update hoot-parser to 3.0.1 ([#836](https://github.com/jonahsnider/doglog/issues/836)) ([61fefeb](https://github.com/jonahsnider/doglog/commit/61fefebb21afd79e560f059421b6cbde91027e36))
* **studio:** use Astryx components consistently and lint custom equivalents ([b57a3cb](https://github.com/jonahsnider/doglog/commit/b57a3cb64741f349d10f8ea96042c40b18e82316))

## [2026.5.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.4.0...studio-v2026.5.0) (2026-12-16)


### Features

* **studio:** add the LEDs shortcut and group related widgets in the picker ([67e9352](https://github.com/jonahsnider/doglog/commit/67e9352829305d325f15f3494e990c1d59cb6259))
* **studio:** animate labels by word and crossfade Cloud status icons ([e6f2e64](https://github.com/jonahsnider/doglog/commit/e6f2e64fd7a4d9807afd68df82cad38f444011ac))
* **studio:** bring dashboard editing and sharing to the standalone iOS app ([22744ed](https://github.com/jonahsnider/doglog/commit/22744edde0ae5eae0bb8169bb9ab87b5e0b5d456))
* **studio:** collapse crowded graph legends and preview them on hover ([e391501](https://github.com/jonahsnider/doglog/commit/e391501326aa454f134f92275a66be2da1e69437)), refs [#781](https://github.com/jonahsnider/doglog/issues/781)
* **studio:** edit the hovered widget's entries with Mod+E ([3a6f52e](https://github.com/jonahsnider/doglog/commit/3a6f52e33e7ec30ac65ef9ac8118b19bbf273c5a))
* **studio:** expand graph and robot palettes to nine colors ([5acf366](https://github.com/jonahsnider/doglog/commit/5acf366abb487d6afd4c9c7393a7aa0b4cec15df)), refs [#786](https://github.com/jonahsnider/doglog/issues/786)
* **studio:** fine-tune the 3D field camera's field of view ([78b5a92](https://github.com/jonahsnider/doglog/commit/78b5a9223a541850108c2716a61268b9df4f57b3)), refs [#780](https://github.com/jonahsnider/doglog/issues/780)
* **studio:** hide dot-prefixed metadata in a searchable entry tree ([426e399](https://github.com/jonahsnider/doglog/commit/426e399176e5e2677487750c2d7bbbe9d6843184)), refs [#784](https://github.com/jonahsnider/doglog/issues/784)
* **studio:** include local Driver Station data in live robot sessions ([7df416a](https://github.com/jonahsnider/doglog/commit/7df416a8d7e67cb97400b47ad50c279d17c81b6f))
* **studio:** open HOOT logs from URLs on web and desktop ([fd751cb](https://github.com/jonahsnider/doglog/commit/fd751cbabb5c3edffced9b4ef64b6d95f140a6d6))
* **studio:** remove entries from widget legends and give Swerve more drawing space ([dafe70c](https://github.com/jonahsnider/doglog/commit/dafe70c705a936ca25bb2ffdc2fd70dc54376c85))
* **studio:** remove graph entries from legend and band labels ([085c4cc](https://github.com/jonahsnider/doglog/commit/085c4cc5dea84e892cf4df1b4e6c0dbf57652c9e)), refs [#782](https://github.com/jonahsnider/doglog/issues/782)
* **studio:** render ANSI colors and text styles in the console ([799eace](https://github.com/jonahsnider/doglog/commit/799eacefab51f4b46953780793c3e234f81a1434)), refs [#783](https://github.com/jonahsnider/doglog/issues/783)
* **studio:** show Cloud connection status in the sidebar ([72936b9](https://github.com/jonahsnider/doglog/commit/72936b9c6e46c1fb3196e7c7cb8289e09fafa398))
* **studio:** show Commands v3 scheduler runs in graph bands ([7dd0368](https://github.com/jonahsnider/doglog/commit/7dd03681a8504c20b00304dcf347d4546f733f64)), refs [#777](https://github.com/jonahsnider/doglog/issues/777)
* **studio:** show current values and Driver Station displays in a Value widget ([f5d5d20](https://github.com/jonahsnider/doglog/commit/f5d5d208e018bb5a71bbb4b621224ed5d1ea04a3))
* **studio:** show finals match numbers in log labels ([52ac0e2](https://github.com/jonahsnider/doglog/commit/52ac0e2dc3fbfdc69dea7d315856dc00524f8d3f))
* **studio:** show team names in invite link previews ([2462ef5](https://github.com/jonahsnider/doglog/commit/2462ef56282ebd731a6275c20243ac33936c8d2e))
* **studio:** show why Commands v3 runs stopped in graph tooltips ([d06b1f9](https://github.com/jonahsnider/doglog/commit/d06b1f993359de5d510da1d902ed9674a6b0bcac)), refs [#777](https://github.com/jonahsnider/doglog/issues/777)
* **studio:** support AdvantageKit tunables ([a25f3ed](https://github.com/jonahsnider/doglog/commit/a25f3ed235a611ad9c4fc75432b14fd7a5851183)), refs [#776](https://github.com/jonahsnider/doglog/issues/776)
* **studio:** support angle wrapping in graphs ([86b61d6](https://github.com/jonahsnider/doglog/commit/86b61d68ddab268065b01fc55e7245f1a16be858))
* **studio:** visualize addressable LED layouts and preview entry colors ([d32cd34](https://github.com/jonahsnider/doglog/commit/d32cd3415ccebc0477ca27e479eec2848c40f08c))


### Bug Fixes

* **studio:** focus entry search with / from the entry tree ([c200cdd](https://github.com/jonahsnider/doglog/commit/c200cdd40c97db343d3ebfd7435ede9a18cf0032)), refs [#773](https://github.com/jonahsnider/doglog/issues/773)
* **studio:** hide recorded NetworkTables schemas from the entry browser ([6cf42d2](https://github.com/jonahsnider/doglog/commit/6cf42d2ac6ee1e92b8950a70b5bf174f1dfb0b62)), refs [#774](https://github.com/jonahsnider/doglog/issues/774)
* **studio:** keep folder backgrounds continuous as sidebar rows exit ([284a90f](https://github.com/jonahsnider/doglog/commit/284a90f99c540dc494a5d2e0755dfd9fe8ca04ae))
* **studio:** keep the live indicator visible as the timeline slides out ([4012d43](https://github.com/jonahsnider/doglog/commit/4012d43670194e36e3a673122d0ce5e465c88716))
* **studio:** match standalone logs to Cloud runs and offer companion logs ([1e3a55e](https://github.com/jonahsnider/doglog/commit/1e3a55ea9f1bb6c70c7bca2fe656f82ab6cbd405))
* **studio:** measure dashboard panes before the first paint ([d04acdb](https://github.com/jonahsnider/doglog/commit/d04acdb67aad960a0f5676c164dc15f5dbf4560a))
* **studio:** prevent the legend toggle from flashing on press in WebKit ([3bc2a9e](https://github.com/jonahsnider/doglog/commit/3bc2a9e3f3c23f35c1077f28f22c9656dc8bdcfd))
* **studio:** replace dot separators with spacing and parenthetical qualifiers ([67b2edb](https://github.com/jonahsnider/doglog/commit/67b2edbfa9ea6fb62dca58b48ee49a9b764d6aeb))
* **studio:** replace the corrupted demo log with a full match ([2d2fc84](https://github.com/jonahsnider/doglog/commit/2d2fc8417bde8381398691a1b32ece1c2c35973e))
* **studio:** resolve AdvantageKit paths across live and recorded sources ([249d121](https://github.com/jonahsnider/doglog/commit/249d121f031c2499df7d29a269ce4e866fcd4cc8)), refs [#775](https://github.com/jonahsnider/doglog/issues/775)
* **studio:** show full edge fades on short scroll ranges ([3d75095](https://github.com/jonahsnider/doglog/commit/3d7509551c411fa4d3fec9d22831e066332e8e56))
* **studio:** show the grab cursor only for draggable widget labels ([fa0a0f1](https://github.com/jonahsnider/doglog/commit/fa0a0f1b8984089705c002ef387474f88506bfe2))
* **studio:** sign iOS builds only during TestFlight export ([ad6a8be](https://github.com/jonahsnider/doglog/commit/ad6a8be1598e0064883284fff95e8384b9c5652e))
* **studio:** unify scroll fades and keep overflowing legends usable ([973d3db](https://github.com/jonahsnider/doglog/commit/973d3db7cebffa369fe04970672bad3a9f43e7ab))
* **studio:** use the Type icon for the Value widget ([f591209](https://github.com/jonahsnider/doglog/commit/f591209434f3dfb90367e7a97d48ac72e79dbe0e))
* **studio:** wait for Connect before contacting a robot in the browser ([6586a6f](https://github.com/jonahsnider/doglog/commit/6586a6f407dbcd10e700ad59ca008e61441018c7))

## [2026.4.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.3.0...studio-v2026.4.0) (2026-12-15)


### Features

* **studio:** connect to remote simulators over secure WebSockets ([0b1c176](https://github.com/jonahsnider/doglog/commit/0b1c1764e3c576e2e26e4ac56dbd8289e8f10b1f))


### Bug Fixes

* **studio:** recognize logged unit suffixes and distinguish acceleration from velocity ([32a6d20](https://github.com/jonahsnider/doglog/commit/32a6d206cae8ee3748064e3653a8f14f60aaa304))


### Performance Improvements

* **studio:** sync team dashboards over one connection ([9ad4bdd](https://github.com/jonahsnider/doglog/commit/9ad4bdddff39ef788fdb2282051c3a42b3a0c95f))

## [2026.3.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.2.0...studio-v2026.3.0) (2026-12-14)


### Features

* **studio:** sync preferred units and display them in charts and tables ([84e93a9](https://github.com/jonahsnider/doglog/commit/84e93a9c00c3c270afc06a794f18bf2a593f45e3))

## [2026.2.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.1.1...studio-v2026.2.0) (2026-12-14)


### Features

* **studio:** animate the What's new card with the sidebar ([f56afd7](https://github.com/jonahsnider/doglog/commit/f56afd75914a7177f2c66e9f14531c593eaae5f3))
* **studio:** bridge Cloud dashboards through linked robots ([1f44cba](https://github.com/jonahsnider/doglog/commit/1f44cba3d82b6cd9428e3056a1ed3da5c24c50c9))
* **studio:** edit Phoenix device names in the robot editor ([d86c09a](https://github.com/jonahsnider/doglog/commit/d86c09a1e06a8a89002a521ba8a54dbbfa0120aa))
* **studio:** run Studio directly on Systemcore ([cba5d35](https://github.com/jonahsnider/doglog/commit/cba5d35ad66e1a9ab308947266eb1c6a9c788b37))
* **studio:** show recent logs and runs in the empty entry browser ([133b227](https://github.com/jonahsnider/doglog/commit/133b22701f36c7c253601b5a79143ed4151c7be3))
* **studio:** show robot modes from HOOT logs ([0b10508](https://github.com/jonahsnider/doglog/commit/0b1050834b368b120702b6a42ba33dc3f2464927))
* **studio:** suggest event and kind filters in run search ([0c65bdf](https://github.com/jonahsnider/doglog/commit/0c65bdf7e188846087ca744200a2ff82c12a2766))


### Bug Fixes

* **studio:** accept weak R2 ETags when pruning prerelease bundles ([9cd6a07](https://github.com/jonahsnider/doglog/commit/9cd6a0724394b38e9196b0ef0230496e5bedb8a6))
* **studio:** align icons and show run locations in tooltips ([e196089](https://github.com/jonahsnider/doglog/commit/e1960893209c67abfbb1f980088a44afeb397a02))
* **studio:** avoid reading cleared widget refs during resize ([a2c464b](https://github.com/jonahsnider/doglog/commit/a2c464be371f8b420a8a3ea10c74372bbd69d70c))
* **studio:** default website link previews to a still image ([#747](https://github.com/jonahsnider/doglog/issues/747)) ([7de6278](https://github.com/jonahsnider/doglog/commit/7de627889cb9ae676d126a771bf1d5e11c2af9ca))
* **studio:** group Cloud robot creation options in a dropdown and link the model guide ([fc4ebda](https://github.com/jonahsnider/doglog/commit/fc4ebdaac470e5520cabe1b783b3194feddd4483))
* **studio:** keep native run discovery out of web builds ([e003bd9](https://github.com/jonahsnider/doglog/commit/e003bd92940423201ea79fe651c4228b9107c222))
* **studio:** keep Smart Placement enabled on Worker deploys ([693cffb](https://github.com/jonahsnider/doglog/commit/693cffbade5f04213d6d89f9ea513c96ec0ca293))
* **studio:** let toast descriptions span the space below actions ([9e3506d](https://github.com/jonahsnider/doglog/commit/9e3506da49adf3e65ddd1e017fb3a5d0bc055560))
* **studio:** shorten the unavailable simulator controls heading ([ede6a3e](https://github.com/jonahsnider/doglog/commit/ede6a3e01d0095955fae752e899dd4c99313a88a))
* **studio:** smooth sidebar transitions for folders and updates ([4907422](https://github.com/jonahsnider/doglog/commit/490742275bea64b802516f1323a3254f725a0746))
* **studio:** smooth theme gradients and distinguish light and dark swatches ([#750](https://github.com/jonahsnider/doglog/issues/750)) ([6777936](https://github.com/jonahsnider/doglog/commit/677793675bccb26ab7d4ab85fa00e6ba2dbad97a))


### Performance Improvements

* **studio:** avoid repeated layout of nested panes on resize ([8b220ea](https://github.com/jonahsnider/doglog/commit/8b220ea817a4d9c4adeefe863a6d9eb170a51241))
* **studio:** prioritize visible WPILOG data and decode the rest in the background ([#759](https://github.com/jonahsnider/doglog/issues/759)) ([da702ab](https://github.com/jonahsnider/doglog/commit/da702ab0417eedf8ed1b56c20a8b94943bf68093))
* **studio:** speed up HOOT loading and graphing with indexed signals ([dcbaca7](https://github.com/jonahsnider/doglog/commit/dcbaca78bed3a196a0c8f167e9bdc015c91b9278))
* **studio:** speed up WPILOG parsing on macOS ([ed41c75](https://github.com/jonahsnider/doglog/commit/ed41c75c5a02703f138eb9e86abc72c7b018d31a))
* **studio:** update live table rows incrementally and reuse sample lookups ([1c6d2e2](https://github.com/jonahsnider/doglog/commit/1c6d2e28d4066967eda04b1a2672075d8897ee14))

## [2026.1.1](https://github.com/jonahsnider/doglog/compare/studio-v2026.1.0...studio-v2026.1.1) (2026-12-13)


### Bug Fixes

* **studio:** avoid reformatting unchanged table cells during video export ([#745](https://github.com/jonahsnider/doglog/issues/745)) ([cd91755](https://github.com/jonahsnider/doglog/commit/cd917553a38b50b632a30a3b566bf1a358722c22))
* **studio:** keep the log timeline visible while connecting ([#744](https://github.com/jonahsnider/doglog/issues/744)) ([d77867b](https://github.com/jonahsnider/doglog/commit/d77867b0c2ce37dcf6825300ed2408e764634c96))

## [2026.1.0](https://github.com/jonahsnider/doglog/compare/studio-v2026.0.0...studio-v2026.1.0) (2026-12-13)


### Features

* **docs:** introduce DogLog Studio alongside the robot library ([1684d33](https://github.com/jonahsnider/doglog/commit/1684d337f95d3cb60342afa0bf904516a7b87b8d))
* **studio:** Doctor Fang ([39e0ba9](https://github.com/jonahsnider/doglog/commit/39e0ba91934b83df1b480e50d6d8412fa6cd7fc9))


### Bug Fixes

* **studio:** keep maximized windows maximized when navigating on Windows ([067ee65](https://github.com/jonahsnider/doglog/commit/067ee65d0b2c1c58d8b04a992d9e50b4894bc040))
* **studio:** require a robot with a movable part before adding numbers to a field ([724cd97](https://github.com/jonahsnider/doglog/commit/724cd971d634918d46f17047a23830a500b78b40))

## 2026.0.0 (2026-12-13)

This is the first stable release of [DogLog Studio](https://doglog.studio).
