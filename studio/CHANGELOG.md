# Changelog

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
