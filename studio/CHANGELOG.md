# Changelog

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
