# Changelog

Release entries are written by release-please from the Conventional Commits since the previous release.

## [0.4.0](https://github.com/TimeToAlign/TimeLineEditor/compare/v0.3.0...v0.4.0) (2026-12-16)


### ⚠ BREAKING CHANGES

* **server:** read a MatchClaim's provenance from its row alone

### Features

* **arranger:** compute the viewport that centres one element as an editor's opening does ([fb591ce](https://github.com/TimeToAlign/TimeLineEditor/commit/fb591ce5b2160cfa42e7639ed82039fc98e204b6))
* **arranger:** count a skeleton's lower levels in their own items in the coordinate flag ([96cf526](https://github.com/TimeToAlign/TimeLineEditor/commit/96cf526b0913f21106ac0c042eadb3f3a9a289d8))
* **arranger:** describe a block outside the open editor by the keys that act on it ([5b9a981](https://github.com/TimeToAlign/TimeLineEditor/commit/5b9a981cb11b01f94c555af7908a92c9b945eb97))
* **arranger:** describe each canvas key row by its keys and purpose ([af8890c](https://github.com/TimeToAlign/TimeLineEditor/commit/af8890ce9c3d42525d994fb7ace224678ae26fc0))
* **arranger:** draw no hidden block and keep none selected ([9f61b83](https://github.com/TimeToAlign/TimeLineEditor/commit/9f61b83e02d0f4071ad89b5cdf4056f2ecc56cdb))
* **arranger:** export where the canvas places each block ([5b243e9](https://github.com/TimeToAlign/TimeLineEditor/commit/5b243e99b082b3e7efee266e75daa86d08954d4d))
* **arranger:** extend a cut name in place on hover ([7c8fc44](https://github.com/TimeToAlign/TimeLineEditor/commit/7c8fc44a0ff6dba8346512b017990279a1737724))
* **arranger:** hit a boundary tick in a zone wider than the tick ([3600a27](https://github.com/TimeToAlign/TimeLineEditor/commit/3600a27db5f5632cb5d5282157f4d1df6fc52c46))
* **arranger:** keep a cut name's flag on hover, hide it with Escape, show it on focus ([a57c802](https://github.com/TimeToAlign/TimeLineEditor/commit/a57c8028e48d1c4f42894fe3b041ff485a91a035))
* **arranger:** name a skeleton's level and unit in the coordinate flag ([b9510bb](https://github.com/TimeToAlign/TimeLineEditor/commit/b9510bb3944f41a2ac6e2c50fe30060b30126b87))
* **arranger:** read a block's default columns structure by structure ([5424c05](https://github.com/TimeToAlign/TimeLineEditor/commit/5424c055b217bb107db67aca07ee4d7a1f433556))
* **arranger:** resize modes as one radio group ([a1a9469](https://github.com/TimeToAlign/TimeLineEditor/commit/a1a946933d83736ca2eb615c3213441755a1f64c))
* **arranger:** shared edit pair and segmented control ([9641b18](https://github.com/TimeToAlign/TimeLineEditor/commit/9641b181575a0ccc70d4310552d28bc8dbd1afc4))
* **arranger:** show a flow row's cut name whole while the focus is in its row ([f6f1b0b](https://github.com/TimeToAlign/TimeLineEditor/commit/f6f1b0b9b07675737421a79a7ecb875635c62821))
* **arranger:** the edited FlowMap row says how many changes are not applied ([bef4bfa](https://github.com/TimeToAlign/TimeLineEditor/commit/bef4bfa0dad9fc23fc9685c7a226a2f76d6bb29d))
* **arranger:** walk a timeline's children by key in its children editor ([18916c9](https://github.com/TimeToAlign/TimeLineEditor/commit/18916c95696f76b32c9026ef27ab7f574c2f9cc6))
* **arranger:** walk the canvas selection by key and name every block ([dda1e27](https://github.com/TimeToAlign/TimeLineEditor/commit/dda1e2784a50ad2b3889a47e02203020dd8f57c9))
* **client:** decode the MatchClaims not shown and report them on loading a table ([29cc845](https://github.com/TimeToAlign/TimeLineEditor/commit/29cc845f633c536e685e2b342d0f98af91293628))
* **client:** export a package through the server ([03795c3](https://github.com/TimeToAlign/TimeLineEditor/commit/03795c3797cc98fa3b5d7ecf7438076883da877a))
* **client:** hand an answer's warnings to one callback ([d18e3ca](https://github.com/TimeToAlign/TimeLineEditor/commit/d18e3ca09f86553810eea32be17bea14abb5bcd7))
* **client:** read a health answer naming no timetoalign ([e3e7403](https://github.com/TimeToAlign/TimeLineEditor/commit/e3e74036df63b351a6e0468bfcda2bc6af8d8ff2))
* **client:** read each MatchClaim's nodes from the events route ([d3b1704](https://github.com/TimeToAlign/TimeLineEditor/commit/d3b1704d0646824e7d91548aba301f9fd5b47039))
* **client:** read the files a package export needs from its refusal ([9afe86d](https://github.com/TimeToAlign/TimeLineEditor/commit/9afe86d0e44bcbb7ae8fdedd986d7036788fe214))
* **client:** read the warnings every computing answer carries ([dab1493](https://github.com/TimeToAlign/TimeLineEditor/commit/dab14936e79a4ee377467a3b7c066d3146c57ff4))
* **core:** a rule within a group matches what its frame holds ([40f6c01](https://github.com/TimeToAlign/TimeLineEditor/commit/40f6c01465041405fce37e04efa0dc43da970c10))
* **core:** arrange each connected structure of a bundle on its own and gather stacks ([811e878](https://github.com/TimeToAlign/TimeLineEditor/commit/811e878af6b15878075120aef94de5f9d60a89d8))
* **core:** compute stacks from a bundle's MatchClaims and set them on its manifest ([aba5ccc](https://github.com/TimeToAlign/TimeLineEditor/commit/aba5ccc636bd63aa319d7a58e97df86df79d6976))
* **core:** draw a bundle's items in the item order its manifest states ([ff2dac8](https://github.com/TimeToAlign/TimeLineEditor/commit/ff2dac8518b43d7ae908fd4f13df48a67c28f603))
* **core:** groups overlapping on a shared root stand in one column ([f7e43e3](https://github.com/TimeToAlign/TimeLineEditor/commit/f7e43e38e398afdbda73883b0b328177ff33c556))
* **core:** know the logical unit ordinals ([6acad0d](https://github.com/TimeToAlign/TimeLineEditor/commit/6acad0d0bda5729f3211b951eb263f424d1550bf))
* **core:** list the timelines and groups a text finds and the editors down to the level showing each ([92f830b](https://github.com/TimeToAlign/TimeLineEditor/commit/92f830b9b1871ac181d20e4b7ab4d398edec9af5))
* **core:** one label order for every list of timelines and groups ([4712413](https://github.com/TimeToAlign/TimeLineEditor/commit/4712413e8c1cbab30f64b023473435a02fcc0ffb))
* **core:** record a block's manifest file by folder, path and digest, and hide blocks ([b872796](https://github.com/TimeToAlign/TimeLineEditor/commit/b872796927f230726b2535cc04453066f8c4fc10))
* **core:** write a manifest back with the [@context](https://github.com/context) its file states ([4d856a1](https://github.com/TimeToAlign/TimeLineEditor/commit/4d856a15fbf2c18ba7f5a40df0f4be42ff20e24f))
* draw a band shown explicitly as present though empty ([53bd5d7](https://github.com/TimeToAlign/TimeLineEditor/commit/53bd5d7540b7d975f3a25e188486d50e288487b0))
* edit what a virtual card's windows show in the virtual card's own editor ([2ebe05a](https://github.com/TimeToAlign/TimeLineEditor/commit/2ebe05ae671f4c1a22590f56e85927dca403e014))
* **editor:** add an Edit menu with Undo, Redo and a list of keyboard shortcuts ([9a65b3a](https://github.com/TimeToAlign/TimeLineEditor/commit/9a65b3a4f3802a1dcd1c243c5eef8e5d6885153e))
* **editor:** edit a selected timeline's line thickness in the Properties tab ([db1e18b](https://github.com/TimeToAlign/TimeLineEditor/commit/db1e18b63c48f965a237f90e36e891068fbfc66c))
* **editor:** export a folder without package.yaml, sending the tables the server needs ([656188d](https://github.com/TimeToAlign/TimeLineEditor/commit/656188de8a0d44c6cefdfc1b0f753797241e4da7))
* **editor:** export the files manifests name and edited manifests in their own form ([7c9cdaa](https://github.com/TimeToAlign/TimeLineEditor/commit/7c9cdaabcf8211f82597750e995bc60463a9b91b))
* **editor:** export the selection or the canvas as SVG, PNG or TikZ in the browser ([887c286](https://github.com/TimeToAlign/TimeLineEditor/commit/887c286f97f4523d0bf51e8451749c8ced42ec5e))
* **editor:** export the workspace or the selected blocks as a package ([7ade3a4](https://github.com/TimeToAlign/TimeLineEditor/commit/7ade3a4ebaa0fd0aa17af7885024b4f8929ff940))
* **editor:** find timelines and groups from a field in the header ([7cc8caf](https://github.com/TimeToAlign/TimeLineEditor/commit/7cc8caf89f000b6513eb171279c1587d06c734d2))
* **editor:** list every gap a root's card draws and add an Automatic switch to the Elisions tab ([21b1fbb](https://github.com/TimeToAlign/TimeLineEditor/commit/21b1fbb8ec4f3bfa5eeb17b52df3ad0242feb52c))
* **editor:** make the inspector's first tab follow the canvas selection ([a796d95](https://github.com/TimeToAlign/TimeLineEditor/commit/a796d95f176984f8ebe5866fc160a499569e85be))
* **editor:** move the focus into Find with the key / outside text fields ([0014db9](https://github.com/TimeToAlign/TimeLineEditor/commit/0014db9470116aef17a056d60a182fd768f89b7e))
* **editor:** on a read-only canvas, select what Find chose on the arranger and centre it without opening editors ([981715f](https://github.com/TimeToAlign/TimeLineEditor/commit/981715ff39db1a81ffcb285eed44d36c4c2d542b))
* **editor:** open folders, zips and dropped files through an import dialog ([4dd8ff3](https://github.com/TimeToAlign/TimeLineEditor/commit/4dd8ff3a2db1f2b5e72e396f5d37fc06846d1bae))
* **editor:** open the editors down to the level that shows a found timeline or group and centre it ([8f02560](https://github.com/TimeToAlign/TimeLineEditor/commit/8f02560f62347fd9ae87b784aae26a17e703ba06))
* **editor:** read files through granted folders, zips and the server's folder ([c29e0ad](https://github.com/TimeToAlign/TimeLineEditor/commit/c29e0adc8be2b2b08acf3f2545c61c568e593265))
* **editor:** record the stacks a block's MatchClaims give when its table is loaded ([6d8b11d](https://github.com/TimeToAlign/TimeLineEditor/commit/6d8b11df794216fff050aa4f4d77fad98a0cd89f))
* **editor:** report the server's warnings in the message bar ([a235e5f](https://github.com/TimeToAlign/TimeLineEditor/commit/a235e5fd42b5dd434a83c7175f65436217350a69))
* **editor:** send a folder MatchClaim table as all of its Parquet files ([1fb4b08](https://github.com/TimeToAlign/TimeLineEditor/commit/1fb4b08961c6a48a56d9d94b8bc0baabd36fe2b2))
* **editor:** shared buttons for the inspector's actions and Discard ([69675fd](https://github.com/TimeToAlign/TimeLineEditor/commit/69675fd5f3fb4419bdb52b7b6ebe3b3fd164bca5))
* **editor:** show a selected ancestor card's geometry read-only ([b71124c](https://github.com/TimeToAlign/TimeLineEditor/commit/b71124c8ee328dd826b70849438c4a05bc190246))
* **editor:** show the export of what the first tab shows in that tab ([a4e6ad2](https://github.com/TimeToAlign/TimeLineEditor/commit/a4e6ad277eabfc4f36348129c362a1769220254f))
* **editor:** sorted checkbox lists with search, Select all and Select none ([dd19c72](https://github.com/TimeToAlign/TimeLineEditor/commit/dd19c7277ab7b771a083a729a078e449884cae62))
* **editor:** switch a facet's bands for a whole group ([a18de90](https://github.com/TimeToAlign/TimeLineEditor/commit/a18de90d795a2a64a88b196a90ce36e9fe516754))
* **editor:** switch a facet's bands for the whole bundle ([317ead1](https://github.com/TimeToAlign/TimeLineEditor/commit/317ead183b1c6240666f0e191fecadc607382348))
* **editor:** switch automatic elisions on every ancestor card of a block at once ([4f790ed](https://github.com/TimeToAlign/TimeLineEditor/commit/4f790ed8f3a517c47fcbe5841486d27201804c2b))
* **editor:** word the server's warnings as one message per answer ([b354278](https://github.com/TimeToAlign/TimeLineEditor/commit/b3542781ad6d281655f24956e33387c2248b4841))
* label unnamed C-Maps by their unit and unnamed groups as such ([9792ef0](https://github.com/TimeToAlign/TimeLineEditor/commit/9792ef016c5e0d50aa82656befefaf641120f592))
* **layout:** a timeline draws its ancestors' conversion maps ([d7b62b1](https://github.com/TimeToAlign/TimeLineEditor/commit/d7b62b18b5cfa8c47755dee96756a91a8c9c7bb6))
* **layout:** adjacent region braces alternate in tone ([cffd998](https://github.com/TimeToAlign/TimeLineEditor/commit/cffd99826e8b9d7d4d0174cae801a446eaf31c73))
* **layout:** an ancestor line draws its timeline's regions and conversion maps ([b01adaa](https://github.com/TimeToAlign/TimeLineEditor/commit/b01adaa04c8ef1995c2774ca4f5fd26925d06f90))
* **layout:** an ancestor line's axis carries the maps it draws ([f778da0](https://github.com/TimeToAlign/TimeLineEditor/commit/f778da0d402899d1eb98bb5dcf9a270fbcc8813f))
* **layout:** draw a segment's or chunk's boundary as a short light tick off its line ([d635afa](https://github.com/TimeToAlign/TimeLineEditor/commit/d635afa58fdcd6e9d7d006a56ba24545bad93b30))
* **layout:** draw no segment labels in one tier when the fit keeps only one text ([5905529](https://github.com/TimeToAlign/TimeLineEditor/commit/59055290dc17e790a3193757cd669f1ef395a300))
* **layout:** draw the labels of a skeleton in one row, dropping those that would overlap ([9c96f81](https://github.com/TimeToAlign/TimeLineEditor/commit/9c96f8121a9d5b40f98bbff3d05ea2471da94bdc))
* **layout:** fit labels in one tier a digit apart at their drawn positions, all firsts or none ([c57687a](https://github.com/TimeToAlign/TimeLineEditor/commit/c57687a32c39648d67064d03b26d3bae46dc6b58))
* **layout:** lay out columns, stack them one under another, arrange by default ([28c5db2](https://github.com/TimeToAlign/TimeLineEditor/commit/28c5db2b9fffc16950d8e2f627232a958f924380))
* **layout:** record the bands each ancestor line draws on its member's card ([c3b2be4](https://github.com/TimeToAlign/TimeLineEditor/commit/c3b2be45518cf1d3b81effa742baba3e144a9e35))
* make one press of several commands one atomic undo step ([8abe07c](https://github.com/TimeToAlign/TimeLineEditor/commit/8abe07cb65f02394835189de47e6c590fc8637d3))
* name exported manifests &lt;name&gt;.tts.yaml and read the table fixture as tables.tts.yaml ([c396c4c](https://github.com/TimeToAlign/TimeLineEditor/commit/c396c4cd8e3314f71a462907532619d5693d2e5a))
* **server,client:** post a MatchClaim table as one or more Parquet files ([9b298a2](https://github.com/TimeToAlign/TimeLineEditor/commit/9b298a284ef59d47234a7c9ada79e2544891ecd4))
* **server:** answer the warnings raised while a route computes ([b2f8b6d](https://github.com/TimeToAlign/TimeLineEditor/commit/b2f8b6d014dc55674031cb2ddf3c17ec32d53520))
* **server:** answer two-node MatchClaims as columns and list the others as not shown ([9ac504b](https://github.com/TimeToAlign/TimeLineEditor/commit/9ac504b612ef32ab9015d57a259c35b13fcf805f))
* **server:** carry a package's local files and its parses' source files in an export ([7b4ef14](https://github.com/TimeToAlign/TimeLineEditor/commit/7b4ef1456411808cf312f9c941a51671d2e39faf))
* **server:** compose an exported package and answer it as a zip ([5e6673f](https://github.com/TimeToAlign/TimeLineEditor/commit/5e6673fa0c2b53c39c4237a8b3ff5e1c8c92e2b7))
* **server:** export a folder without package.yaml whose tables the registry locates ([90e646b](https://github.com/TimeToAlign/TimeLineEditor/commit/90e646b6767be8b5e158d596987d98f56404565c))
* **server:** open a folder or file given as `tilie PATH` ([03bb44c](https://github.com/TimeToAlign/TimeLineEditor/commit/03bb44cee8afa422d13a5d4a734caeb4b5ce789f))
* **server:** read MatchClaim nodes; the events route answers each claim's nodes ([cbd5a45](https://github.com/TimeToAlign/TimeLineEditor/commit/cbd5a4587565e7788e3485049e361db3b008173f))
* turn a virtual timeline's sources on per band, and edit what its windows show at the source ([d119d5a](https://github.com/TimeToAlign/TimeLineEditor/commit/d119d5aee7bfdb41a856eaa5c1281cb22f4ad75e))
* **writers:** cut a rectangle of the canvas as the page and embed the fonts in SVG ([4286235](https://github.com/TimeToAlign/TimeLineEditor/commit/4286235ae276dd3615f91345e94d288bf2210166))
* **writers:** step through a band's elements, read through the press rules ([3bc5c68](https://github.com/TimeToAlign/TimeLineEditor/commit/3bc5c684c2004373d54c7e28bc3e2cecb071f3a6))
* **writers:** tell a refused TikZ font directory before writing ([b375d2e](https://github.com/TimeToAlign/TimeLineEditor/commit/b375d2e051d6d78a208ca89d803a0e0c39ef6123))


### Bug Fixes

* **arranger:** a flow row's cut name shows whole only on its own focus ([25c480a](https://github.com/TimeToAlign/TimeLineEditor/commit/25c480ab515707c2cb07141f84eef228d70dd045))
* **arranger:** a member of a group on a shared root moves unless the rules give a cycle ([fdfb208](https://github.com/TimeToAlign/TimeLineEditor/commit/fdfb208fef49cf38c16f3f57871e649a1d0e3253))
* **arranger:** a name's flag follows the canvas's own focus and hides on Escape anywhere ([c717e2f](https://github.com/TimeToAlign/TimeLineEditor/commit/c717e2fc4945159dde48248815338027d86d3bbf))
* **arranger:** a visible focus ring on the chosen segment ([c2bd8f7](https://github.com/TimeToAlign/TimeLineEditor/commit/c2bd8f733f46d915ec223c5beb283add4febfe54))
* **arranger:** an ancestor line lists no conversion map ([491a3cd](https://github.com/TimeToAlign/TimeLineEditor/commit/491a3cdfc2eae85e2ff30e2a8638a7d21f40d077))
* **arranger:** announce a moved block in the words of blocks ([d61300f](https://github.com/TimeToAlign/TimeLineEditor/commit/d61300f57fdbcf5f87deddb02709640a8eed7e99))
* **arranger:** arrow keys, Home and End reach a radio group on the canvas ([145102b](https://github.com/TimeToAlign/TimeLineEditor/commit/145102b9e24be636e8efdbd549af6c118710850e))
* **arranger:** ask again for measure maps on a new pin after no server answered ([a2f8592](https://github.com/TimeToAlign/TimeLineEditor/commit/a2f8592a995e4a2aa01307008ba72d4125bf23da))
* **arranger:** fall back to bisection where the resize extent shrinks ([fb301b8](https://github.com/TimeToAlign/TimeLineEditor/commit/fb301b81d27c55fed3a8108624068e11cfd6a0c7))
* **arranger:** join the resize radio group with the flow switch panel ([132736b](https://github.com/TimeToAlign/TimeLineEditor/commit/132736bf34b07ca46a0a65bc683c1a55c6ae34e4))
* **arranger:** keep a cut name's flag opaque and under the pointer across redraws ([262263f](https://github.com/TimeToAlign/TimeLineEditor/commit/262263f2fb05f502126426b3edcf0ac7ee92b376))
* **arranger:** keep the server's message of a failed measure-map expansion and ask again on a new pin ([56490b9](https://github.com/TimeToAlign/TimeLineEditor/commit/56490b93a58495cf479a5bc9c8c26e28cc9979ad))
* **arranger:** keep the server's refusal of flow findings and state it in the flow pane ([e85d5d0](https://github.com/TimeToAlign/TimeLineEditor/commit/e85d5d027fb11e46ebf527fc52fd8864d12c02f0))
* **arranger:** lay out and step an arranged matrix over the shown blocks only ([dc8e2d8](https://github.com/TimeToAlign/TimeLineEditor/commit/dc8e2d80b8cb5ca78c2fb1eb038523d170e3b491))
* **arranger:** leave Enter to a button in the canvas ([e554be6](https://github.com/TimeToAlign/TimeLineEditor/commit/e554be663135c402d6fb5ea67eb00cbd488fae4a))
* **arranger:** move a reading at a seam to the run of the line holding it ([7928d55](https://github.com/TimeToAlign/TimeLineEditor/commit/7928d55481bfa4923870ebaea92f0ca79dba607b))
* **arranger:** move and step through the columns of an arranged block ([f494240](https://github.com/TimeToAlign/TimeLineEditor/commit/f4942404f96bf95ce8f93a7686e735b4ae766a7c))
* **arranger:** report a failed flow recompute as a server failure ([e493d80](https://github.com/TimeToAlign/TimeLineEditor/commit/e493d80da62743e00c9b19a3b3b798c71ff48485))
* **arranger:** say why a gap the arrangement cuts is not deleted ([8cc05d9](https://github.com/TimeToAlign/TimeLineEditor/commit/8cc05d990bc035fb012034351227003a0c407215))
* **arranger:** select nothing by Enter when the editor refuses to open ([8cfa27b](https://github.com/TimeToAlign/TimeLineEditor/commit/8cfa27b81a4d44c79a5a30e9c054e6c02c3bb3bc))
* **arranger:** show a selected cut name's flag only on keyboard focus ([20e9dba](https://github.com/TimeToAlign/TimeLineEditor/commit/20e9dbaf8d8b738b5044ab0e4ec85243ff53f237))
* **arranger:** state no other item's position where a block's items are arranged ([87c7b4d](https://github.com/TimeToAlign/TimeLineEditor/commit/87c7b4d11379c069cabfbf3d0ef153ef4cee7476))
* **arranger:** take Shift+Enter where the selection has no container ([1eb6b95](https://github.com/TimeToAlign/TimeLineEditor/commit/1eb6b9556d36524926f7c4894205df6ff4004243))
* **arranger:** tell a refused flow control from findings no server answered ([5eee285](https://github.com/TimeToAlign/TimeLineEditor/commit/5eee2854b3712612c390691921a9a2580dc6efa0))
* **arranger:** track canUndo and canRedo on the live store ([092d80f](https://github.com/TimeToAlign/TimeLineEditor/commit/092d80f6ef6e54084448e7f42a1e3a55e76da6ca))
* **client:** a throwing warned callback no longer rejects a successful call ([dfa2c2d](https://github.com/TimeToAlign/TimeLineEditor/commit/dfa2c2df81edba0c16d5b8e1d2d33cbb91d81614))
* **client:** accept measure map rows that state no offset ([82431b7](https://github.com/TimeToAlign/TimeLineEditor/commit/82431b76db697b9c256aabb41cccfcd56156191a))
* **client:** read a health check left unanswered for 10 seconds as an unreachable server ([9612a68](https://github.com/TimeToAlign/TimeLineEditor/commit/9612a6855030026b6e329c1139424d858bb39929))
* **client:** refuse a part longer than a 32-bit length can state ([3ac7573](https://github.com/TimeToAlign/TimeLineEditor/commit/3ac7573b25bb268bd16f50484d57d825e438f0e3))
* **client:** reject a refused measure-maps request with the server's message ([0c27409](https://github.com/TimeToAlign/TimeLineEditor/commit/0c274090029ed1aca9606774276d34eb1df1af05))
* **core:** a default measure-map row keeps its predecessor's stated offset 0 ([f5ee17e](https://github.com/TimeToAlign/TimeLineEditor/commit/f5ee17ed60722597a1fabc0266de03040d7fbd89))
* **core:** a rule within a group lies inside that group ([c122524](https://github.com/TimeToAlign/TimeLineEditor/commit/c12252461169c98eab392331054b3db7663cb7c3))
* **core:** count a skeleton's values in their axis's number type ([914d7c0](https://github.com/TimeToAlign/TimeLineEditor/commit/914d7c0b93211ef54c75fe1fad6afc7cd518405c))
* **core:** drop an ID that stops being an item from the manifest's item order ([f650782](https://github.com/TimeToAlign/TimeLineEditor/commit/f6507827516a9e643a9cae27f852ce591d353c09))
* **core:** drop unused prefixes from the [@context](https://github.com/context) a file states ([ce9e747](https://github.com/TimeToAlign/TimeLineEditor/commit/ce9e747dd1cd9178ded3ea2484776e7de73bc779))
* **core:** follow the manifest's item order in every reader of a block's items ([b11b3f6](https://github.com/TimeToAlign/TimeLineEditor/commit/b11b3f60209f43af87dc215c569786f5d3db3de3))
* **core:** join a row that completes the bar before it into one floating measure ([b6d9bac](https://github.com/TimeToAlign/TimeLineEditor/commit/b6d9bac2ccb280e86aeca8af4b147ff98ef26b94))
* **core:** keep a prefix used only in element provenance in the held context ([a6bae2c](https://github.com/TimeToAlign/TimeLineEditor/commit/a6bae2c2ee2aadf6649dce8b78a0c2f587264cf3))
* **core:** match alternate as a drawn region would in style and the editor guard ([e2a62ee](https://github.com/TimeToAlign/TimeLineEditor/commit/e2a62eed558875e179f55ed29917341abbc6eaa6))
* **core:** read a manifest holding a top-level problems list as a manifest ([a06fae7](https://github.com/TimeToAlign/TimeLineEditor/commit/a06fae749af9122df994a2aed20faabca9b6d3ac))
* **core:** read a short first measure stating no offset as an anacrusis in floating measures ([3e261df](https://github.com/TimeToAlign/TimeLineEditor/commit/3e261df21fb67fee8d531a8e2cc568945ef871d4))
* **core:** refuse . and .. in a manifest file's path, and name old locations outside the workspace's folder ([16f28c2](https://github.com/TimeToAlign/TimeLineEditor/commit/16f28c2d89ae95898e4c0ceb171fc55f502c5f14))
* **core:** select a timeline by one address in its timeline and children editors ([c4b5cce](https://github.com/TimeToAlign/TimeLineEditor/commit/c4b5cce1f70ac8907d421954a0b8afd6721814b2))
* **core:** select what a press selects when Find chooses a timeline ([417bb71](https://github.com/TimeToAlign/TimeLineEditor/commit/417bb71a8c5659de911924f090e98136cc99a9d8))
* **core:** show a member in the group editor of the first group listing it in the manifest's order ([ab4e43a](https://github.com/TimeToAlign/TimeLineEditor/commit/ab4e43a5d411f9d6c67d9a8172453a261f85d0c1))
* **core:** type a block's stacks as the schema does ([03b7a98](https://github.com/TimeToAlign/TimeLineEditor/commit/03b7a98e0407505ab271e294712c5f406f769f26))
* draw a group's lone ancestor card in that group when stacking from MatchClaims ([f1334fd](https://github.com/TimeToAlign/TimeLineEditor/commit/f1334fd963a3060bb9b1163e2d28ace356abcc26))
* draw a halo under a selected stroke, give the inspector the flag colours, compare the saved view by content ([b52b2a8](https://github.com/TimeToAlign/TimeLineEditor/commit/b52b2a84756ecd5d836407634ef9c19cb9fa9555))
* **editor:** / reaches Find from a checkbox, radio button or select; only a text field keeps it ([160558a](https://github.com/TimeToAlign/TimeLineEditor/commit/160558a9e2f98ec50e6ab1493912ba8526994ec9))
* **editor:** a bundle's band switch reaches the bands that hold something ([9cb11d7](https://github.com/TimeToAlign/TimeLineEditor/commit/9cb11d7d97517f98c29f55cc5165ae5b190f433a))
* **editor:** a bundle's band switch settles in one press ([2251afa](https://github.com/TimeToAlign/TimeLineEditor/commit/2251afa7c971eb7d1e0d9bd6a0e5970473ec983c))
* **editor:** a group's and the bundle's band switches read every drawing of a band ([8fdcf12](https://github.com/TimeToAlign/TimeLineEditor/commit/8fdcf12f6316653bc2244decb0a81f28ba32a1ea))
* **editor:** announce the MatchClaim table read from a status region kept mounted ([603b7a2](https://github.com/TimeToAlign/TimeLineEditor/commit/603b7a2a6dcc3fe39d2c2315c030052d9fb3d6ac))
* **editor:** Cancel's Yes and Delete all are the danger answers ([885f090](https://github.com/TimeToAlign/TimeLineEditor/commit/885f090ca5177d9e69a817ef6074927b9c6b1ee1))
* **editor:** decode location segments, skip macOS metadata in zips, list a server folder once ([4287829](https://github.com/TimeToAlign/TimeLineEditor/commit/4287829a4653af4bdab5ca468bb8ddb90e5e21fc))
* **editor:** empty a checkbox list's search when the list stands for another subject ([db44322](https://github.com/TimeToAlign/TimeLineEditor/commit/db44322baba4a4f210ca6dca32ad958e6da139eb))
* **editor:** end the kind of a Find entry of a hidden block with a full stop ([61b0aa7](https://github.com/TimeToAlign/TimeLineEditor/commit/61b0aa7b160c18a9e9453c784d447b6d753e33cd))
* **editor:** export the canvas as drawn and copy within the press ([8c84a5a](https://github.com/TimeToAlign/TimeLineEditor/commit/8c84a5a68efdbda55697e3f8388661a397e71201))
* **editor:** find a lone manifest's root as TimeToShare's package_root_of does ([9a343c8](https://github.com/TimeToAlign/TimeLineEditor/commit/9a343c868408088550b9cb721b0118505a58aaed))
* **editor:** Find empties its field when an entry is chosen and when / focuses it ([e000903](https://github.com/TimeToAlign/TimeLineEditor/commit/e000903d905e0b3298e9319b7e1270bde5301a09))
* **editor:** import a folder of many manifests in one run ([a937128](https://github.com/TimeToAlign/TimeLineEditor/commit/a937128b1a11dc6d495f0c662e34a46e0cf35a83))
* **editor:** keep the space before the reason a Find entry of a hidden block states ([68f65bf](https://github.com/TimeToAlign/TimeLineEditor/commit/68f65bf5e90cbd4394af22bfe44ef0df2ac65bc6))
* **editor:** keep unreadable stored type profiles and report failed writes ([0995960](https://github.com/TimeToAlign/TimeLineEditor/commit/09959603154bc800ef2f6673aa37b68197a2ad94))
* **editor:** labels that read alike carry their IDs, and IDs reach the keyboard ([c9142ac](https://github.com/TimeToAlign/TimeLineEditor/commit/c9142ac7dd5d0482ca286d9b2719cf54b9e849e9))
* **editor:** load the font licences as text so the development server exports them ([1c1bd5c](https://github.com/TimeToAlign/TimeLineEditor/commit/1c1bd5c0f7c64d87df680d7c1d3741ca9b919454))
* **editor:** open nothing at startup once the editor is unmounted ([7af4fb0](https://github.com/TimeToAlign/TimeLineEditor/commit/7af4fb09816675ca869a9577fd7337a0d0f6a3ff))
* **editor:** open what the page was asked to open after the restore question ([3233938](https://github.com/TimeToAlign/TimeLineEditor/commit/32339383d29705b5ea4ca4e9e712249a402d7813))
* **editor:** post failed browser-storage writes of the user's settings as errors ([4aa5422](https://github.com/TimeToAlign/TimeLineEditor/commit/4aa5422a904cb00fc74f44405b115a5d43ad65bb))
* **editor:** post one error per failed dialog load however many actions wait on it ([ec32f4d](https://github.com/TimeToAlign/TimeLineEditor/commit/ec32f4d934439106c7f28e1f429161c29848c7ea))
* **editor:** read a shared root as drawn once in every arrangement ([55779af](https://github.com/TimeToAlign/TimeLineEditor/commit/55779af4b56b7b65e550795e235184afc89d05ff))
* **editor:** read band presence from the drawing, define the selection colour once ([bdd7c20](https://github.com/TimeToAlign/TimeLineEditor/commit/bdd7c2022e3daea0ccb67319381b3da36c0910b8))
* **editor:** read the package export's offer after its dialog has loaded ([e8a5705](https://github.com/TimeToAlign/TimeLineEditor/commit/e8a57052a75ec7b6fdfb673a8baaa092c8083036))
* **editor:** refuse an export naming files outside the package, hidden or unreadable ([89d3868](https://github.com/TimeToAlign/TimeLineEditor/commit/89d386830bc7aaf08ff47100177d5b3d8e6702a5))
* **editor:** refuse the Automatic switch whole when derived gaps cannot be stored ([477e0f5](https://github.com/TimeToAlign/TimeLineEditor/commit/477e0f5c20f2b5a9b94b7ed82afd1c60f51e480c))
* **editor:** send no part of a folder table a held file replaces, whichever block names it ([892fb6a](https://github.com/TimeToAlign/TimeLineEditor/commit/892fb6aea2450c2aa38ae4129027c13c079358f2))
* **editor:** show a MatchClaim table read under way and never let a late automatic load replace a table held ([89ab8ff](https://github.com/TimeToAlign/TimeLineEditor/commit/89ab8ffab8e93dd48c8478d353bb9d5854be3650))
* **editor:** show a refused autosave lock instead of never starting ([fd0ae2c](https://github.com/TimeToAlign/TimeLineEditor/commit/fd0ae2c60485811d05d693b3583b19af8fe3f53d))
* **editor:** show an ancestor card's rows when its root lies behind several frames ([c46bdce](https://github.com/TimeToAlign/TimeLineEditor/commit/c46bdce0d4c22b469053542c325ca9e1db0b76bb))
* **editor:** stop a MatchClaim table load once another workspace is opened ([6f6e227](https://github.com/TimeToAlign/TimeLineEditor/commit/6f6e2273a236c2493d41b390cc86691499e71df5))
* **editor:** tell folders of one name apart and keep each workspace's grants its own ([9090605](https://github.com/TimeToAlign/TimeLineEditor/commit/909060594a8df3b740dc71099c22f364ef91a59a))
* **editor:** the caller names a question's destructive answer ([ee59429](https://github.com/TimeToAlign/TimeLineEditor/commit/ee5942982ed1850fd7b8911433c077d4dc5d6df6))
* **editor:** the server's count of warnings left out is reported every time ([c0a2c07](https://github.com/TimeToAlign/TimeLineEditor/commit/c0a2c07ec44bd244b1853de9470d8170d2eeb853))
* **editor:** type the drawer's inspector as null once unmounted ([77b7fb1](https://github.com/TimeToAlign/TimeLineEditor/commit/77b7fb15759d5ca697baa07f19aeca241cf077ef))
* keep hidden blocks out of the selection and out of arranged arrow steps ([3b98338](https://github.com/TimeToAlign/TimeLineEditor/commit/3b983383395ca069263aca05259363d66f17fa78))
* **layout:** a line in a window inherits its source's maps ([1cdde35](https://github.com/TimeToAlign/TimeLineEditor/commit/1cdde355cce4ad5b1ac12f24f3eb8e840dfb65a7))
* **layout:** a map drawn once per piece crosses a gap by its own piece's span ([d753b7a](https://github.com/TimeToAlign/TimeLineEditor/commit/d753b7a945884399631702ac37de6cdc76e206b9))
* **layout:** a rule within a group shows no band explicitly ([338be77](https://github.com/TimeToAlign/TimeLineEditor/commit/338be7714c0a018ec301f3954f2b1ff937b8276b))
* **layout:** an ancestor line's axis lists no map ([888803b](https://github.com/TimeToAlign/TimeLineEditor/commit/888803bb6101ce499d81118ccf46f775d4e36a7b))
* **layout:** draw a root of any unit shared by stacked groups once, each group at its offset ([4db9241](https://github.com/TimeToAlign/TimeLineEditor/commit/4db9241092ab9a9e9e93ac7720423c2b9e96fe33))
* **layout:** draw a root shared by stacked groups once, one card behind them all ([f358a1f](https://github.com/TimeToAlign/TimeLineEditor/commit/f358a1f4ae163079f515a76b03e8cc41d9e183db))
* **layout:** draw every seconds frame at one scale and keep a root's elision mode there ([29c29b0](https://github.com/TimeToAlign/TimeLineEditor/commit/29c29b0277afead072b7785a48518b4d480fbd20))
* **layout:** draw the roots of a vertical arrangement at one scale, left-aligned ([0f4b5cb](https://github.com/TimeToAlign/TimeLineEditor/commit/0f4b5cb48a9d1c097c4141f04fb9ee9de3ef841b))
* **layout:** draw the seconds of a vertical arrangement at one scale behind their frames ([9cbea31](https://github.com/TimeToAlign/TimeLineEditor/commit/9cbea317d569df89bee5b36117a7fc9d77aef349))
* **layout:** keep the ancestor card of every group standing off a shared root's line ([8f8ce86](https://github.com/TimeToAlign/TimeLineEditor/commit/8f8ce86a3bebfdc7de5c6c67855a8d31558e251c))
* **layout:** keep the boundary's reserved half-height k for reach, bands and labels ([e03562d](https://github.com/TimeToAlign/TimeLineEditor/commit/e03562d7abb97f7ae2ad19134b4e84be35da7e9c))
* **layout:** name a root drawn once behind several groups by itself, not by the first group's member ([99b7334](https://github.com/TimeToAlign/TimeLineEditor/commit/99b733462e5f63c2ea7eb2ed6d0810ca2903b820))
* **layout:** never cut a group's title ([452cce1](https://github.com/TimeToAlign/TimeLineEditor/commit/452cce1ce5436c717fd9b638994ad80c9d0a89da))
* **layout:** stand a group's cards at the shared scale one under another above its frame ([a756a99](https://github.com/TimeToAlign/TimeLineEditor/commit/a756a995f883bcf52b53c41424bdf478f9e416cf))
* **layout:** stand a stack's items at the x of its hanging item in a column ([b472e2b](https://github.com/TimeToAlign/TimeLineEditor/commit/b472e2b974424f4f11af023396a67f7f8f5afaf7))
* **layout:** start a card drawn once below the line of a higher one it shares groups with ([4fc60e8](https://github.com/TimeToAlign/TimeLineEditor/commit/4fc60e8c4353990128646ba5da59004c7d538bfb))
* let a band list's display press pass inside the flow-control editor ([92b7fc9](https://github.com/TimeToAlign/TimeLineEditor/commit/92b7fc9bb1350f505876b7f757af37ce1c8285b7))
* move a one-frame ancestor card by its frame, compare the autosaved view by content ([16cf2ea](https://github.com/TimeToAlign/TimeLineEditor/commit/16cf2ea1e02afac9e22cd1171769f724df2937b6))
* pan a Shift wheel horizontally under every user agent ([c91d735](https://github.com/TimeToAlign/TimeLineEditor/commit/c91d735b9dc5f8ed121a86778bf81ed914fa7598))
* place a row's card right of the flow editor's pane ([15d75a0](https://github.com/TimeToAlign/TimeLineEditor/commit/15d75a008cd60ad13feb04973db82a5accd67d81))
* read a manifest without MatchStamps as holding none in the side-effect guard ([bd73890](https://github.com/TimeToAlign/TimeLineEditor/commit/bd73890158f984a73d51df8bd5fc0c0e67fa1463))
* read a package's shared MatchClaim table as each manifest's rows ([be6175d](https://github.com/TimeToAlign/TimeLineEditor/commit/be6175d9512fef64d445ffb194cd4db9fb8cd65e))
* refuse foreign rows without a MatchClaim resource and keep blocks sharing a table in step ([fb2da3f](https://github.com/TimeToAlign/TimeLineEditor/commit/fb2da3f71255a2e25442e6aad301e6534400b3d6))
* **server:** a library failing on import is logged, not fatal at start ([96b8d05](https://github.com/TimeToAlign/TimeLineEditor/commit/96b8d05ea45478c07cb491e8601275f6ef77928a))
* **server:** answer unexpected failures with a readable 500 and name missing packages ([13932af](https://github.com/TimeToAlign/TimeLineEditor/commit/13932af3295d1f3b27106f146704db8fd4890dc9))
* **server:** ask for a registry's tables only for a manifest no package.yaml lists ([02db452](https://github.com/TimeToAlign/TimeLineEditor/commit/02db452d46728b251ce46516e682da0ea13dbf15))
* **server:** bound the warnings by message length and header bytes, losing none ([976c91d](https://github.com/TimeToAlign/TimeLineEditor/commit/976c91d67926e6f74bcbdef19bb6f919aab94899))
* **server:** carry no hidden file and never ask for a source file no request can state ([1284abe](https://github.com/TimeToAlign/TimeLineEditor/commit/1284abeaafd6fe55cedcf9fcf5692efbb01d41e0))
* **server:** collapse and bound answered warnings, keep failure text from public clients ([28a05ce](https://github.com/TimeToAlign/TimeLineEditor/commit/28a05ce03bd9fbb42649bd75edd58bd8d2735966))
* **server:** compose packages from a registry without vanished_in or in parts ([1149a15](https://github.com/TimeToAlign/TimeLineEditor/commit/1149a15b0da1fc56862cd80c64ca766fb2f4e87d))
* **server:** draw every MatchClaim of two nodes on two distinct timelines ([4774923](https://github.com/TimeToAlign/TimeLineEditor/commit/47749238da462e6629afd33a1bac8493f8734042))
* **server:** import the computing libraries once when the app is built ([835fbf2](https://github.com/TimeToAlign/TimeLineEditor/commit/835fbf238bdc202d7d2103f24e56b0ef2d98a0ee))
* **server:** keep every file of an exported package inside the server's temporary folder ([49a9ac8](https://github.com/TimeToAlign/TimeLineEditor/commit/49a9ac8486e19b3c6b48aa929dce9b25c8d3aaf1))
* **server:** open a manifest in the package that lists it, refuse a root without a name ([8073676](https://github.com/TimeToAlign/TimeLineEditor/commit/8073676b9a5b4b2ca054e57bf7eaf99ceade65a4))
* **server:** read a MatchClaim's provenance from its row alone ([bd28fea](https://github.com/TimeToAlign/TimeLineEditor/commit/bd28fea3066206cbec82f300c316d6bf806e9d16))
* **server:** resolve MatchClaim sides that name a virtual timeline ([311d08b](https://github.com/TimeToAlign/TimeLineEditor/commit/311d08b122611a003ff31f7eb39d7d83f3b28b49))
* **server:** state the membership rule when refusing a MatchClaim of another manifest ([eefbfa5](https://github.com/TimeToAlign/TimeLineEditor/commit/eefbfa55455207373823c30076e49a7c515a559a))
* **server:** the package export's 501 names the package, not the import text ([11d0d6a](https://github.com/TimeToAlign/TimeLineEditor/commit/11d0d6a87b574140d721440575d09ff194712e7f))
* **server:** write a composed package's registry to tables/registry.parquet ([3cdf97c](https://github.com/TimeToAlign/TimeLineEditor/commit/3cdf97ccbcb99e2ecec9ebdbde0d1a46086366d3))
* show an empty band from the band list's Visible box ([37db5d7](https://github.com/TimeToAlign/TimeLineEditor/commit/37db5d78656a85303f923c2698b2ca5d0405f7e2))
* the Edit button selects what the opened editor shows chosen; selection colours through one token ([4b64351](https://github.com/TimeToAlign/TimeLineEditor/commit/4b643514abc3388368f426bdd6438c8a7887a2cb))
* **writers:** give a child timeline's bands the timeline as their container ([b0a6f2e](https://github.com/TimeToAlign/TimeLineEditor/commit/b0a6f2ebeba91ca6b1ee33233bdcf6ef2403aed0))
* **writers:** open the children and flow-control editors from a selected band the drawing does not record ([62de780](https://github.com/TimeToAlign/TimeLineEditor/commit/62de7804b304b3547d71aa1a8b30ed2d7807c1db))
* **writers:** tell a segment line by the manifest in the children editor's walk ([71768cf](https://github.com/TimeToAlign/TimeLineEditor/commit/71768cff1a69a04f50fa4a0e82d42c42a35feef2))
* **writers:** write a drawing element by element so a large one does not exhaust the call stack ([904285f](https://github.com/TimeToAlign/TimeLineEditor/commit/904285f51bd2bb78d0ad9df1774c2c49009955e4))


### Performance Improvements

* **arranger:** answer coordinate readings and removal previews from indexes ([a218731](https://github.com/TimeToAlign/TimeLineEditor/commit/a218731ac82a9d6b61f97eddee027d47aa4b8261))
* **arranger:** follow a resize at the pointer, lay it out only at rest ([4532cf5](https://github.com/TimeToAlign/TimeLineEditor/commit/4532cf5a133f5c089e8f5f7354e8fb2dafa79ca0))
* **arranger:** keep the entries keyed last for the 16 manifests keyed last only ([2458821](https://github.com/TimeToAlign/TimeLineEditor/commit/2458821aa209d165a12ca7d669dd8e9b903e6ae9))
* **arranger:** keep what a new length leaves unchanged in entries, descriptors and the cull index ([af2205f](https://github.com/TimeToAlign/TimeLineEditor/commit/af2205f93ef37f5be5eddbf0dd3df971f7025deb))
* **arranger:** lay out a resting resize only where it changes ([615784d](https://github.com/TimeToAlign/TimeLineEditor/commit/615784df634e1c5e891473bbacac6fe743e6a052))
* **arranger:** load the drawing fonts as WOFF2 on the canvas ([4acf64d](https://github.com/TimeToAlign/TimeLineEditor/commit/4acf64dbeed434fd1be54fa1ec596038ea807cb1))
* **arranger:** read a leaving card's copied attributes once per element ([417e615](https://github.com/TimeToAlign/TimeLineEditor/commit/417e6159a6c8b9f6566160a046a4d4624773546a))
* **arranger:** read a selection's affected addresses and its region from per-manifest indexes ([803895b](https://github.com/TimeToAlign/TimeLineEditor/commit/803895b37365d38b620265dd78e30c235a59032b))
* **arranger:** read every anchor of a card through one index of its members ([23cc4ab](https://github.com/TimeToAlign/TimeLineEditor/commit/23cc4abaeae309a9601e8d8b3fbbb36a473ae0ed))
* **arranger:** read what a selection reads of a manifest while the browser is idle ([2d70393](https://github.com/TimeToAlign/TimeLineEditor/commit/2d703938deb9dee0253efc9d0140399227e528d2))
* **arranger:** redraw a block node's elements only where a change reaches them ([a43a05e](https://github.com/TimeToAlign/TimeLineEditor/commit/a43a05ee4af90672f25db43e8aed01f71e9ee1d0))
* **arranger:** set the canvas zoom on the marks and ribbons alone ([c2305e8](https://github.com/TimeToAlign/TimeLineEditor/commit/c2305e83b6cded870423ac424556eefe8e1c280a))
* **arranger:** write a selection's flags onto the elements it changes, rendering none ([2a5c38f](https://github.com/TimeToAlign/TimeLineEditor/commit/2a5c38f7ae3a209e7746bd0cff2491e63fe6b235))
* **arranger:** zoom the marks on their own layer and render a block's elements where the view reaches them ([bb0060b](https://github.com/TimeToAlign/TimeLineEditor/commit/bb0060b63b1ec69b721c0561cda3e8b91bab7fa2))
* **core:** answer removals from an index per manifest and list a drawing's elements once ([9eeccc4](https://github.com/TimeToAlign/TimeLineEditor/commit/9eeccc49b2b05452065457e073f151ea46e26ed6))
* **core:** check a command's manifest through a validator that remembers what it read ([4891cdb](https://github.com/TimeToAlign/TimeLineEditor/commit/4891cdb6f826ef133031452d55424ee8d09d04d8))
* **core:** complete and order a command's manifest reading only the parts it changed ([0e04556](https://github.com/TimeToAlign/TimeLineEditor/commit/0e045564e9d9e764a6c2c694271550eb1c2ee80c))
* **core:** copy only the parts of a manifest that a removal changes ([e01b43d](https://github.com/TimeToAlign/TimeLineEditor/commit/e01b43d193d8cdec18f481c64e2320cbdc48e75f))
* **core:** faster address keys, code-point comparison, axis reads, float values and number format ([f6fc4d5](https://github.com/TimeToAlign/TimeLineEditor/commit/f6fc4d5d5c0b64d64b844eeacd236fb199147d63))
* **core:** find the members a timestamp crosses through an index of their spans ([1e42970](https://github.com/TimeToAlign/TimeLineEditor/commit/1e4297046b6377d68543f00006f34764ad4749a0))
* **core:** memoise the columns of a vertical block and the shared roots ([f257930](https://github.com/TimeToAlign/TimeLineEditor/commit/f257930baee025f0792db4e91c79248e5988b1ec))
* **core:** read a manifest file once and normalise each manifest once ([cedfde3](https://github.com/TimeToAlign/TimeLineEditor/commit/cedfde33aa7c3a75bb84316559abb13f4c93c062))
* **core:** read a payload in place and list a drawing's elements through the one completer ([225d00f](https://github.com/TimeToAlign/TimeLineEditor/commit/225d00f5147554ce317c5bee4550724520f0ee83))
* **core:** read a timestamp's map rows without building a row axis each ([da18412](https://github.com/TimeToAlign/TimeLineEditor/commit/da18412344e4370c06d44c41ea1b3851dd8093a0))
* **core:** write the workspace file from the kept text of unchanged manifests and entries ([80ddc0a](https://github.com/TimeToAlign/TimeLineEditor/commit/80ddc0a16cb51cc89647d48a4f9bcbbda7b7db74))
* **editor:** autosave in idle time and never while a pointer is pressed ([15287a1](https://github.com/TimeToAlign/TimeLineEditor/commit/15287a1e2d64731697d088d2e0fde3f580e99e60))
* **editor:** import a manifest from the value read for its label ([a905efd](https://github.com/TimeToAlign/TimeLineEditor/commit/a905efd0af67295a02f2febaacbcee927e6f462f))
* **editor:** keep a MatchClaim table's anchor indexes for its four keys used last ([ecdc86c](https://github.com/TimeToAlign/TimeLineEditor/commit/ecdc86c6825b114cb8062247fe00c8ebf00b4465))
* **editor:** load the rarely opened dialogs when first opened ([c59fb23](https://github.com/TimeToAlign/TimeLineEditor/commit/c59fb23c181d0da4597c7bce84226c7719a0c810))
* **editor:** read the Properties tab's band controls from an index of the manifest's element keys ([95e7fa4](https://github.com/TimeToAlign/TimeLineEditor/commit/95e7fa4a8762a3100a8f63854427351f92a75367))
* **layout:** draw a block's size request from its drawing without one ([1af396c](https://github.com/TimeToAlign/TimeLineEditor/commit/1af396c77095f4f2371fe450b1c581734e55c179))
* **layout:** keep each card's traversal and level 0 across lengths ([d99180a](https://github.com/TimeToAlign/TimeLineEditor/commit/d99180a847bc53d27b8f1eba064a5d5405346c0a))
* **layout:** keep each line's band contents across lengths ([102fbc4](https://github.com/TimeToAlign/TimeLineEditor/commit/102fbc4acc5f3906b20a479488e5a522362e5921))
* **layout:** keep the axes' spans and the stored-elision check per traversal ([8905844](https://github.com/TimeToAlign/TimeLineEditor/commit/8905844c44e23be6475975da6a251587c3ad3cbb))
* **layout:** keep the cascade across draws and find each key's rules by its signature ([4615525](https://github.com/TimeToAlign/TimeLineEditor/commit/4615525969ec1e320d3006d1c3c74944271eef68))
* **layout:** read a drawn line by its key from a map kept per drawing ([8050a91](https://github.com/TimeToAlign/TimeLineEditor/commit/8050a91b952bf3712395cc7b5c8405ed9e2c0300))
* **layout:** take right edges and point bounds in one pass that builds no arrays ([43b0e10](https://github.com/TimeToAlign/TimeLineEditor/commit/43b0e108b98fa63736c52454369431747f48cd33))

## [0.3.0](https://github.com/TimeToAlign/TimeLineEditor/compare/v0.2.0...v0.3.0) (2026-10-22)


### ⚠ BREAKING CHANGES

* address elements by objects and accept free ids unique across a manifest
* manifests and workspace files must carry the marker "timetoshare": "0.1.0"; a file with the marker "timeskeleton" is refused as not a TimeToShare manifest.
* read the revised manifest with abstract conversion maps, measure maps and flow-control elements
* the workspace file is format version 3, which adds `sessions` and a session entry kind to the journal and `places` and `bands` to every block; version 2 files are refused.

### Features

* address elements by objects and accept free ids unique across a manifest ([d732333](https://github.com/TimeToAlign/TimeLineEditor/commit/d732333ba2e429528fb66f00a6204b095a85a57f))
* bands as units, drawn per timeline and moved in the timeline editor ([1aef4ae](https://github.com/TimeToAlign/TimeLineEditor/commit/1aef4aebc270249c831d6b55845e9623ed603198))
* draw a timeline in several groups with one card per group ([ec38bc1](https://github.com/TimeToAlign/TimeLineEditor/commit/ec38bc18904649a168cd10fcc4995da5bb964842))
* edit bundles, groups and timelines in editors on the canvas ([2dc066b](https://github.com/TimeToAlign/TimeLineEditor/commit/2dc066bd18b346872cd3b0742a6f1796f6f6b2c6))
* edit group and bundle blocks, drawn with cards, frames and ancestor lines ([d0393c1](https://github.com/TimeToAlign/TimeLineEditor/commit/d0393c158a4e344096d5d3cc719f76e1d2903c43))
* hold one manifest shape per block, with segment delete, unknown length and unknown-key warnings ([e54e60a](https://github.com/TimeToAlign/TimeLineEditor/commit/e54e60a3e1fcae7c506bca32514f0c87f77af4d4))
* level tab, workspace name, gap spacing and editor selection fixes ([9aa5fe8](https://github.com/TimeToAlign/TimeLineEditor/commit/9aa5fe863ecc5de2d9028b14d517190046222a83))
* mark every box around the selection, thinning outward, and name every inspected element ([bbd82f8](https://github.com/TimeToAlign/TimeLineEditor/commit/bbd82f8465da1d5b65e54ec4552320e719bd7b97))
* read and write TimeToShare 0.1.0 manifests ([1b20731](https://github.com/TimeToAlign/TimeLineEditor/commit/1b20731fac17ecd9e092cc62fd7ccf76f773cf05))
* read the revised manifest with abstract conversion maps, measure maps and flow-control elements ([8a41908](https://github.com/TimeToAlign/TimeLineEditor/commit/8a419085fc5e9ab0f51508d53769a618e7d1f543))
* resize every box alike, undo one change at a time, edit each element's geometry ([03b738f](https://github.com/TimeToAlign/TimeLineEditor/commit/03b738f8d234b4261574fd2143f32d63294eff6a))
* select the box a press hits, refuse segment Delete, show a disabled Locked checkbox ([54e322f](https://github.com/TimeToAlign/TimeLineEditor/commit/54e322fe6510a3f1bc456205f4819c9e7911db0c))
* split the inspector into Properties and Manifest tabs, with a minimal view ([a8d46a4](https://github.com/TimeToAlign/TimeLineEditor/commit/a8d46a41b19e19cb295842f1d6a69a60d5818c9c))
* stretch every box vertically and keep requested margins in proportion ([64f1a95](https://github.com/TimeToAlign/TimeLineEditor/commit/64f1a950a5f3121f2530d26ffba9dcb129c35c6c))
* undo closed editor sessions by runs, move a multi-selection in the bundle editor ([4f0c747](https://github.com/TimeToAlign/TimeLineEditor/commit/4f0c7476755f11769c5f569fe4ebbd363d380462))


### Bug Fixes

* mark a group frame that holds the selection, and show Locked as a plain readable checkbox ([6c2eea5](https://github.com/TimeToAlign/TimeLineEditor/commit/6c2eea5744666a668b5dc5840f5ddecf82dd5166))

## [0.2.0](https://github.com/TimeToAlign/TimeLineEditor/compare/v0.1.0...v0.2.0) (2026-10-12)


### ⚠ BREAKING CHANGES

* the 24 earlier commands are replaced by `add`, `set`, `remove` and `style`; workspace values hold `blocks`; manifests follow timeskeleton 0.5.0.
* block records and commands use `scale` for the drawing scale; `zoom`, `margins`, `background` and `nameColumn` are no longer accepted.
* draw manifests per the TimeSkeleton drawing specification
* separate the workspace, its blocks and their manifests

### Features

* arrange blocks on a Svelte Flow canvas ([0ad0eeb](https://github.com/TimeToAlign/TimeLineEditor/commit/0ad0eebf5814dbd6d2de932f90b9f66bc2a83126))
* **core:** the editable TimeSkeleton document with commands, invariants and a Yjs binding ([ac427a7](https://github.com/TimeToAlign/TimeLineEditor/commit/ac427a77ef9d5e2a79bba865f5ec5d9dcb43efc5))
* draw manifests per the TimeSkeleton drawing specification ([4801604](https://github.com/TimeToAlign/TimeLineEditor/commit/480160475f47150e062f48046c3a253236fa1bbf))
* edit the workspace through four addressed commands and a journal ([f86591f](https://github.com/TimeToAlign/TimeLineEditor/commit/f86591ffa7bfc7161a783b29ffc15196f98b8836))
* lay out TimeSkeleton documents and write them as SVG and TikZ ([0218776](https://github.com/TimeToAlign/TimeLineEditor/commit/0218776c0e4b3f23fada5e2e01a79a6d62dc1735))
* open, save, import and inspect workspaces in the editor ([2011c6a](https://github.com/TimeToAlign/TimeLineEditor/commit/2011c6a931b6964626c1e3bed93a2f469ce7f42f))
* rename zoom to scale and draw per the revised specification ([1a18f0b](https://github.com/TimeToAlign/TimeLineEditor/commit/1a18f0b81e9885c19bf5c68476a9c5099632a6a0))
* separate the workspace, its blocks and their manifests ([9723c6c](https://github.com/TimeToAlign/TimeLineEditor/commit/9723c6c01796f5a58a95d1abbb34c93ee508f22f))


### Bug Fixes

* **editor:** keep the selection in step with the canvas and make the placement form follow gestures ([91dbaed](https://github.com/TimeToAlign/TimeLineEditor/commit/91dbaedf0bc9bccdfee54b4f48252516d0f341b7))

## [0.1.0] - 2026-10-10

### Added

- A pnpm TypeScript workspace with six packages and an enforced dependency ladder.
- A Svelte 5 browser shell with Arranger, Inspector, and Diagnostics panes and a health readout.
- A FastAPI local server with token, Host, and Origin protections, `/api/health`, static app serving, and the `tilie` command.
- Python and TypeScript test gates, dependency checks, release version checking, CI, wheel bundling, and PyPI trusted-publishing workflow configuration.
- Architecture decisions for the selected tools and distribution design.
- `Referrer-Policy: no-referrer` on every server response.

### Changed

- `tilie` hands the run's token to the editor in the URL fragment (`/#token=…`) instead of the query, so it never reaches the server's access log; the editor removes it from the address bar and the history entry.
- The `tilie-server` classifier is `Development Status :: 3 - Alpha`.
- The server manifest declares compatible ranges for its runtime and build dependencies (`fastapi>=0.141,<1`, `uvicorn[standard]>=0.53,<1`, `hatchling>=1.32`); `uv.lock` keeps the exact resolved versions.
