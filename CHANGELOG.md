# Changelog

Release entries are written by release-please from the Conventional Commits since the previous release.

## [0.4.0](https://github.com/TimeToAlign/TimeLineEditor/compare/v0.3.0...v0.4.0) (2026-11-30)


### ⚠ BREAKING CHANGES

* **server:** read a MatchClaim's provenance from its row alone
* `MeasureKnot` no longer has `next`.

### Features

* answer the findings of every flow convention with their cause ([3dd48b7](https://github.com/TimeToAlign/TimeLineEditor/commit/3dd48b7a21b965e4a78a57826b0f7ad4987ca0c5))
* **arranger:** count a skeleton's lower levels in their own items in the coordinate flag ([96cf526](https://github.com/TimeToAlign/TimeLineEditor/commit/96cf526b0913f21106ac0c042eadb3f3a9a289d8))
* **arranger:** drag handles on a selected region's brace ([bb35d1f](https://github.com/TimeToAlign/TimeLineEditor/commit/bb35d1f6ae6b6591af08f0c7a74598e5a7891690))
* **arranger:** draw no hidden block and keep none selected ([9f61b83](https://github.com/TimeToAlign/TimeLineEditor/commit/9f61b83e02d0f4071ad89b5cdf4056f2ecc56cdb))
* **arranger:** export where the canvas places each block ([5b243e9](https://github.com/TimeToAlign/TimeLineEditor/commit/5b243e99b082b3e7efee266e75daa86d08954d4d))
* **arranger:** extend a cut name in place on hover ([7c8fc44](https://github.com/TimeToAlign/TimeLineEditor/commit/7c8fc44a0ff6dba8346512b017990279a1737724))
* **arranger:** flow editor rows keep their order, gaps are typed in their row ([5fb8c0d](https://github.com/TimeToAlign/TimeLineEditor/commit/5fb8c0db3bca6e767093e3f6100a3e1408086667))
* **arranger:** FlowMap rows pan with the canvas, place at their rows, add gaps at once ([cb91377](https://github.com/TimeToAlign/TimeLineEditor/commit/cb91377a82ef25e5b7ecb435dc71e27287df1975))
* **arranger:** hide virtual cards on Delete and edit hand-made FlowMaps in place ([242b24b](https://github.com/TimeToAlign/TimeLineEditor/commit/242b24bd32b6de9f0e50ce38e99029353722b065))
* **arranger:** hit a boundary tick in a zone wider than the tick ([3600a27](https://github.com/TimeToAlign/TimeLineEditor/commit/3600a27db5f5632cb5d5282157f4d1df6fc52c46))
* **arranger:** make a frame's flow switch one undo step ([c1ea515](https://github.com/TimeToAlign/TimeLineEditor/commit/c1ea51585dec97062529528babc64ba2fcbc6099))
* **arranger:** name a skeleton's level and unit in the coordinate flag ([b9510bb](https://github.com/TimeToAlign/TimeLineEditor/commit/b9510bb3944f41a2ac6e2c50fe30060b30126b87))
* **arranger:** open the flow editor from a root card's flow control band ([330e21f](https://github.com/TimeToAlign/TimeLineEditor/commit/330e21fa762df9b444a5a70bafa63090070ab342))
* **arranger:** read a block's default columns structure by structure ([5424c05](https://github.com/TimeToAlign/TimeLineEditor/commit/5424c055b217bb107db67aca07ee4d7a1f433556))
* **arranger:** ribbons, flow rows on the coordinate flag and the flow switch ([bc84703](https://github.com/TimeToAlign/TimeLineEditor/commit/bc84703edae1b8ec483a7e61a2ccf405dad0eb48))
* **arranger:** show a child's flow control as a read-only band in its timeline editor ([7f4e741](https://github.com/TimeToAlign/TimeLineEditor/commit/7f4e74133b728d53b3d46a688b47fc5d4355ba87))
* **arranger:** show a chunk's ribbons over its segment, brace and written section ([ce22063](https://github.com/TimeToAlign/TimeLineEditor/commit/ce220632a528be1281957d4bf04136674e4f8cb6))
* **arranger:** show a cut name whole on hover and cut the flow rows' names ([c560f5e](https://github.com/TimeToAlign/TimeLineEditor/commit/c560f5e8a3fa2dc37680ebf7136c0c0cf867d690))
* **arranger:** show a flag while a region handle is dragged ([88e7e4c](https://github.com/TimeToAlign/TimeLineEditor/commit/88e7e4cc07404bfdfe428c83fd8dca2fd0897867))
* **arranger:** the flow editor, a pane of a root's FlowMaps under its card ([19d0e6b](https://github.com/TimeToAlign/TimeLineEditor/commit/19d0e6b118486a3d3faf25b17e8df3451143df22))
* ask before a deletion everywhere, and hide a root instead of deleting it ([85b286e](https://github.com/TimeToAlign/TimeLineEditor/commit/85b286edf3e40b51d2eda9dc4ac6bef2548a31f0))
* **client:** decode the MatchClaims not shown and report them on loading a table ([29cc845](https://github.com/TimeToAlign/TimeLineEditor/commit/29cc845f633c536e685e2b342d0f98af91293628))
* **client:** export a package through the server ([03795c3](https://github.com/TimeToAlign/TimeLineEditor/commit/03795c3797cc98fa3b5d7ecf7438076883da877a))
* **client:** read each MatchClaim's nodes from the events route ([d3b1704](https://github.com/TimeToAlign/TimeLineEditor/commit/d3b1704d0646824e7d91548aba301f9fd5b47039))
* **client:** read the files a package export needs from its refusal ([9afe86d](https://github.com/TimeToAlign/TimeLineEditor/commit/9afe86d0e44bcbb7ae8fdedd986d7036788fe214))
* **core:** a rule within a group matches what its frame holds ([40f6c01](https://github.com/TimeToAlign/TimeLineEditor/commit/40f6c01465041405fce37e04efa0dc43da970c10))
* **core:** accept elisions on virtual timelines ([58d5a1f](https://github.com/TimeToAlign/TimeLineEditor/commit/58d5a1fd706f46bebef14659602abad4b019cfa6))
* **core:** arrange each connected structure of a bundle on its own and gather stacks ([811e878](https://github.com/TimeToAlign/TimeLineEditor/commit/811e878af6b15878075120aef94de5f9d60a89d8))
* **core:** band orders and arrangements of virtual timelines; ID prefixes in one place ([86c9623](https://github.com/TimeToAlign/TimeLineEditor/commit/86c96235ee1c5543a99ec2105b2af094be63dfae))
* **core:** commands over FlowMaps and virtual timelines, and the flow editor ([a4d3ac0](https://github.com/TimeToAlign/TimeLineEditor/commit/a4d3ac0db04fe78f8a92923f9388cb517713ae60))
* **core:** compute stacks from a bundle's MatchClaims and set them on its manifest ([aba5ccc](https://github.com/TimeToAlign/TimeLineEditor/commit/aba5ccc636bd63aa319d7a58e97df86df79d6976))
* **core:** draw a bundle's items in the item order its manifest states ([ff2dac8](https://github.com/TimeToAlign/TimeLineEditor/commit/ff2dac8518b43d7ae908fd4f13df48a67c28f603))
* **core:** find a destination's section start among the section breaks of the whole tree ([36bf633](https://github.com/TimeToAlign/TimeLineEditor/commit/36bf63327aef2463b7c21324b947d865f703f62d))
* **core:** groups overlapping on a shared root stand in one column ([f7e43e3](https://github.com/TimeToAlign/TimeLineEditor/commit/f7e43e38e398afdbda73883b0b328177ff33c556))
* **core:** join a split bar numbered as two measures into one floating measure ([4e8ed5a](https://github.com/TimeToAlign/TimeLineEditor/commit/4e8ed5a856a0ea0348e0792d4e5bfa53998a1cce))
* **core:** know the logical unit ordinals ([6acad0d](https://github.com/TimeToAlign/TimeLineEditor/commit/6acad0d0bda5729f3211b951eb263f424d1550bf))
* **core:** list conversion maps and flow control on switched cards ([22c4353](https://github.com/TimeToAlign/TimeLineEditor/commit/22c435306468e74a40e62f2fa16888585d0b8f44))
* **core:** list switched cards and frames unfolded onto their FlowMap ([3978eb4](https://github.com/TimeToAlign/TimeLineEditor/commit/3978eb4388ce46a57637ec3fc8958fd30bdf46f6))
* **core:** list the symbols, brackets and label stacks of flow control ([af51707](https://github.com/TimeToAlign/TimeLineEditor/commit/af51707748d59a191840a0a350f8303ff7776d07))
* **core:** list virtual cards, their chunks and timestamps as drawn elements ([7bd40d8](https://github.com/TimeToAlign/TimeLineEditor/commit/7bd40d883af35e517250998731d6103c3af5cdc1))
* **core:** make several commands one undo step with Store.edit ([97cf5e2](https://github.com/TimeToAlign/TimeLineEditor/commit/97cf5e2786a9528bf78aa1b2dc3633d7c2d2821b))
* **core:** match a selector's class against the classes a region's type statement names ([1e50759](https://github.com/TimeToAlign/TimeLineEditor/commit/1e5075942ac27a5809c451374c5fd44473458cbf))
* **core:** mint random IDs in dispatch and journal them in the command ([eb2e022](https://github.com/TimeToAlign/TimeLineEditor/commit/eb2e0229830e2df05a0c6b3c8cc85fef1d91257a))
* **core:** read the rows of one measure number as one floating measure ([d10f5af](https://github.com/TimeToAlign/TimeLineEditor/commit/d10f5affab2209b1450dde4090e269ca8bd7d50a))
* **core:** recompute a computed FlowMap in place, its virtual timelines' lengths following ([a7011d5](https://github.com/TimeToAlign/TimeLineEditor/commit/a7011d59e5fe6275e6264de17e6edaec79df8674))
* **core:** record a block's manifest file by folder, path and digest, and hide blocks ([b872796](https://github.com/TimeToAlign/TimeLineEditor/commit/b872796927f230726b2535cc04453066f8c4fc10))
* **core:** resolve FlowMaps and virtual timelines without a server ([dd01483](https://github.com/TimeToAlign/TimeLineEditor/commit/dd01483e61d96a2f2d4441ae7066b20fa3312996))
* **core:** say what the place of a jump's destination names ([db2219d](https://github.com/TimeToAlign/TimeLineEditor/commit/db2219d2a6627c3a97fedc49ded7658fa46d4007))
* **core:** the flow-control editor edits the flow-control elements of its root's tree ([e15242c](https://github.com/TimeToAlign/TimeLineEditor/commit/e15242c8e483b93e814ced42fffdc81b6fd44992))
* **core:** write a manifest back with the [@context](https://github.com/context) its file states ([4d856a1](https://github.com/TimeToAlign/TimeLineEditor/commit/4d856a15fbf2c18ba7f5a40df0f4be42ff20e24f))
* draw a band shown explicitly as present though empty ([53bd5d7](https://github.com/TimeToAlign/TimeLineEditor/commit/53bd5d7540b7d975f3a25e188486d50e288487b0))
* draw a FlowMap's line as a segment line of its chunks, with windows onto their sources ([9f68fbb](https://github.com/TimeToAlign/TimeLineEditor/commit/9f68fbb6b661bf37896bc66fcb791ca9620b98ea))
* edit what a virtual card's windows show in the virtual card's own editor ([2ebe05a](https://github.com/TimeToAlign/TimeLineEditor/commit/2ebe05ae671f4c1a22590f56e85927dca403e014))
* **editor:** add jumps, endings and their destinations from the Flow control tab ([9f1a948](https://github.com/TimeToAlign/TimeLineEditor/commit/9f1a9483cff9e1d4d83e469546bd8585e7e66360))
* **editor:** ask before a deletion that also deletes virtual timelines ([5086781](https://github.com/TimeToAlign/TimeLineEditor/commit/50867815a7297573030418d093ef39c13757635e))
* **editor:** band toggles reach a timeline or its whole tree, never disabled ([26511d3](https://github.com/TimeToAlign/TimeLineEditor/commit/26511d30c37e107ff9dca6751c9309b50c1b6b0f))
* **editor:** children editor, adding flow control, and the flow editor's tab ([adf1621](https://github.com/TimeToAlign/TimeLineEditor/commit/adf162169479233a72e9b75c420c79069bbd9058))
* **editor:** declare each display control once and disable the ones that change nothing ([20a68bd](https://github.com/TimeToAlign/TimeLineEditor/commit/20a68bde33db0d415131641bc204ca21b08c58a2))
* **editor:** edit a selected timeline's line thickness in the Properties tab ([db1e18b](https://github.com/TimeToAlign/TimeLineEditor/commit/db1e18b63c48f965a237f90e36e891068fbfc66c))
* **editor:** export a folder without package.yaml, sending the tables the server needs ([656188d](https://github.com/TimeToAlign/TimeLineEditor/commit/656188de8a0d44c6cefdfc1b0f753797241e4da7))
* **editor:** export the files manifests name and edited manifests in their own form ([7c9cdaa](https://github.com/TimeToAlign/TimeLineEditor/commit/7c9cdaabcf8211f82597750e995bc60463a9b91b))
* **editor:** export the selection or the canvas as SVG, PNG or TikZ in the browser ([887c286](https://github.com/TimeToAlign/TimeLineEditor/commit/887c286f97f4523d0bf51e8451749c8ced42ec5e))
* **editor:** export the workspace or the selected blocks as a package ([7ade3a4](https://github.com/TimeToAlign/TimeLineEditor/commit/7ade3a4ebaa0fd0aa17af7885024b4f8929ff940))
* **editor:** keep the server token for the tab across a reload ([f7e704c](https://github.com/TimeToAlign/TimeLineEditor/commit/f7e704c2cb88e6bb3ed6f53fa5d2f296edb014b2))
* **editor:** list a timeline's regions in a Regions tab and its bands with Visible boxes ([27bbfaa](https://github.com/TimeToAlign/TimeLineEditor/commit/27bbfaa1a36ad779c93d8555df5be2620e34175f))
* **editor:** list every gap a root's card draws and add an Automatic switch to the Elisions tab ([21b1fbb](https://github.com/TimeToAlign/TimeLineEditor/commit/21b1fbb8ec4f3bfa5eeb17b52df3ad0242feb52c))
* **editor:** make the inspector's first tab follow the canvas selection ([a796d95](https://github.com/TimeToAlign/TimeLineEditor/commit/a796d95f176984f8ebe5866fc160a499569e85be))
* **editor:** mark and scroll to the selection in the Manifest tab's text ([1180f26](https://github.com/TimeToAlign/TimeLineEditor/commit/1180f263bca3ed0374536a18ba647b6cfd6f47f4))
* **editor:** open folders, zips and dropped files through an import dialog ([4dd8ff3](https://github.com/TimeToAlign/TimeLineEditor/commit/4dd8ff3a2db1f2b5e72e396f5d37fc06846d1bae))
* **editor:** read files through granted folders, zips and the server's folder ([c29e0ad](https://github.com/TimeToAlign/TimeLineEditor/commit/c29e0adc8be2b2b08acf3f2545c61c568e593265))
* **editor:** record the stacks a block's MatchClaims give when its table is loaded ([6d8b11d](https://github.com/TimeToAlign/TimeLineEditor/commit/6d8b11df794216fff050aa4f4d77fad98a0cd89f))
* **editor:** refuse to import a manifest a block already holds ([1bcb754](https://github.com/TimeToAlign/TimeLineEditor/commit/1bcb754a14d14252ae445afb56c68bdf4be1fe28))
* **editor:** send a folder MatchClaim table as all of its Parquet files ([1fb4b08](https://github.com/TimeToAlign/TimeLineEditor/commit/1fb4b08961c6a48a56d9d94b8bc0baabd36fe2b2))
* **editor:** show a region's extent, a jump's destinations and display toggles ([bf0fa1f](https://github.com/TimeToAlign/TimeLineEditor/commit/bf0fa1f6339df65d8dc368d080f793d1f3995955))
* **editor:** show a selected ancestor card's geometry read-only ([b71124c](https://github.com/TimeToAlign/TimeLineEditor/commit/b71124c8ee328dd826b70849438c4a05bc190246))
* **editor:** show the export of what the first tab shows in that tab ([a4e6ad2](https://github.com/TimeToAlign/TimeLineEditor/commit/a4e6ad277eabfc4f36348129c362a1769220254f))
* **editor:** show the name of a CHUNK side of a MatchClaim ([ca1bbb9](https://github.com/TimeToAlign/TimeLineEditor/commit/ca1bbb9757bf1e55fbb4257a176b591eab4afc92))
* **editor:** switch a facet's bands for a whole group ([a18de90](https://github.com/TimeToAlign/TimeLineEditor/commit/a18de90d795a2a64a88b196a90ce36e9fe516754))
* **editor:** switch a facet's bands for the whole bundle ([317ead1](https://github.com/TimeToAlign/TimeLineEditor/commit/317ead183b1c6240666f0e191fecadc607382348))
* **editor:** switch automatic elisions on every ancestor card of a block at once ([4f790ed](https://github.com/TimeToAlign/TimeLineEditor/commit/4f790ed8f3a517c47fcbe5841486d27201804c2b))
* **editor:** toggle a flow element's symbol, brackets and labels ([a15696b](https://github.com/TimeToAlign/TimeLineEditor/commit/a15696b449c3607cb1f8fbce4074692cf26e5631))
* **layout:** a timeline draws its ancestors' conversion maps ([d7b62b1](https://github.com/TimeToAlign/TimeLineEditor/commit/d7b62b18b5cfa8c47755dee96756a91a8c9c7bb6))
* **layout:** adjacent region braces alternate in tone ([cffd998](https://github.com/TimeToAlign/TimeLineEditor/commit/cffd99826e8b9d7d4d0174cae801a446eaf31c73))
* **layout:** an ancestor line draws its timeline's regions and conversion maps ([b01adaa](https://github.com/TimeToAlign/TimeLineEditor/commit/b01adaa04c8ef1995c2774ca4f5fd26925d06f90))
* **layout:** an ancestor line's axis carries the maps it draws ([f778da0](https://github.com/TimeToAlign/TimeLineEditor/commit/f778da0d402899d1eb98bb5dcf9a270fbcc8813f))
* **layout:** cascade the label-display property ([f6e342d](https://github.com/TimeToAlign/TimeLineEditor/commit/f6e342d50cc533a2dfc5e8c56bbc55f35618efc5))
* **layout:** draw a root's flow control over its whole tree with symbols, brackets and label stacks ([7f4ffb2](https://github.com/TimeToAlign/TimeLineEditor/commit/7f4ffb27633af4bb7c69ba2e5ea06a4f00e72225))
* **layout:** draw a segment's or chunk's boundary as a short light tick off its line ([d635afa](https://github.com/TimeToAlign/TimeLineEditor/commit/d635afa58fdcd6e9d7d006a56ba24545bad93b30))
* **layout:** draw a volta as a fork of arrows and keep a gap of 2 around symbols ([a0daf72](https://github.com/TimeToAlign/TimeLineEditor/commit/a0daf7206a89a2d344d235ecedc8d67cfb6de008))
* **layout:** draw cards switched to a FlowMap and frames carried onto it ([e4a9bbd](https://github.com/TimeToAlign/TimeLineEditor/commit/e4a9bbdf4ae6b2b30a7ef5d3d0edad31196202ed))
* **layout:** draw no segment labels in one tier when the fit keeps only one text ([5905529](https://github.com/TimeToAlign/TimeLineEditor/commit/59055290dc17e790a3193757cd669f1ef395a300))
* **layout:** draw only shared roots once in a side-by-side row; name order; elisions custom by default ([2f9a34c](https://github.com/TimeToAlign/TimeLineEditor/commit/2f9a34cc283c82fef5058ea10b0b5a9187bec755))
* **layout:** draw the labels of a skeleton in one row, dropping those that would overlap ([9c96f81](https://github.com/TimeToAlign/TimeLineEditor/commit/9c96f8121a9d5b40f98bbff3d05ea2471da94bdc))
* **layout:** draw virtual timelines as cards with the chunks of their FlowMaps ([58ae1a9](https://github.com/TimeToAlign/TimeLineEditor/commit/58ae1a9c907d7669a023f548f9e619ee9dc8f55b))
* **layout:** fit labels in one tier a digit apart at their drawn positions, all firsts or none ([c57687a](https://github.com/TimeToAlign/TimeLineEditor/commit/c57687a32c39648d67064d03b26d3bae46dc6b58))
* **layout:** keep a switched card's bands and draw elisions on placed virtual cards ([57c4c3c](https://github.com/TimeToAlign/TimeLineEditor/commit/57c4c3cdf2c398a89a67a74309f7737b78c3db41))
* **layout:** keep regions in their rows and move a conflicting label to a further tier with a leader line ([407582e](https://github.com/TimeToAlign/TimeLineEditor/commit/407582e61619fb413ef94c9a713898f8f20891a2))
* **layout:** lay out a row of one band order together, its children kept in their rows ([537d014](https://github.com/TimeToAlign/TimeLineEditor/commit/537d014615d0d978744d277a00468dab9a25c456))
* **layout:** lay out columns, stack them one under another, arrange by default ([28c5db2](https://github.com/TimeToAlign/TimeLineEditor/commit/28c5db2b9fffc16950d8e2f627232a958f924380))
* **layout:** record the bands each ancestor line draws on its member's card ([c3b2be4](https://github.com/TimeToAlign/TimeLineEditor/commit/c3b2be45518cf1d3b81effa742baba3e144a9e35))
* **layout:** show a flow element's name, end the last volta bracket, hide a tree's flow control with its root's band ([ead0d45](https://github.com/TimeToAlign/TimeLineEditor/commit/ead0d45a72eb2a93b12941e6675aff66dae32825))
* **layout:** spread a fork's branches over 70 degrees and let the reading decide where destinations land ([69c26e8](https://github.com/TimeToAlign/TimeLineEditor/commit/69c26e88cac2f91fb85c4a0c7dbd6aa0d1807ce8))
* **layout:** unfold the ancestor lines of a carried child member ([7c55c6a](https://github.com/TimeToAlign/TimeLineEditor/commit/7c55c6ab6ef356cd0894c8397f447ed1dbe4ef12))
* lengthen the volta fork's arrows, set each pass at its tip, and fade flow control by the reading ([caf58e5](https://github.com/TimeToAlign/TimeLineEditor/commit/caf58e5c670eacd075ab6c979a0bb08d6e9bfebb))
* make one press of several commands one atomic undo step ([8abe07c](https://github.com/TimeToAlign/TimeLineEditor/commit/8abe07cb65f02394835189de47e6c590fc8637d3))
* name exported manifests &lt;name&gt;.tts.yaml and read the table fixture as tables.tts.yaml ([c396c4c](https://github.com/TimeToAlign/TimeLineEditor/commit/c396c4cd8e3314f71a462907532619d5693d2e5a))
* open the editor of what is hit and highlight bands in every view ([16c178e](https://github.com/TimeToAlign/TimeLineEditor/commit/16c178e6173975ed4db3b6ba2f8fcd552965f567))
* read flow control by the user's belief, else by the block's belief filter ([e042074](https://github.com/TimeToAlign/TimeLineEditor/commit/e042074459f15f625737ecf255c659f29d717082))
* **server,client:** post a MatchClaim table as one or more Parquet files ([9b298a2](https://github.com/TimeToAlign/TimeLineEditor/commit/9b298a284ef59d47234a7c9ada79e2544891ecd4))
* **server:** answer two-node MatchClaims as columns and list the others as not shown ([9ac504b](https://github.com/TimeToAlign/TimeLineEditor/commit/9ac504b612ef32ab9015d57a259c35b13fcf805f))
* **server:** carry a package's local files and its parses' source files in an export ([7b4ef14](https://github.com/TimeToAlign/TimeLineEditor/commit/7b4ef1456411808cf312f9c941a51671d2e39faf))
* **server:** compose an exported package and answer it as a zip ([5e6673f](https://github.com/TimeToAlign/TimeLineEditor/commit/5e6673fa0c2b53c39c4237a8b3ff5e1c8c92e2b7))
* **server:** export a folder without package.yaml whose tables the registry locates ([90e646b](https://github.com/TimeToAlign/TimeLineEditor/commit/90e646b6767be8b5e158d596987d98f56404565c))
* **server:** open a folder or file given as `tilie PATH` ([03bb44c](https://github.com/TimeToAlign/TimeLineEditor/commit/03bb44cee8afa422d13a5d4a734caeb4b5ce789f))
* **server:** read MatchClaim nodes; the events route answers each claim's nodes ([cbd5a45](https://github.com/TimeToAlign/TimeLineEditor/commit/cbd5a4587565e7788e3485049e361db3b008173f))
* show a MatchClaim side's CHUNK or NOMATCH sentinel ([a1d3c0a](https://github.com/TimeToAlign/TimeLineEditor/commit/a1d3c0ae98192d89643cc5f91c51f83ce92c3b68))
* turn a virtual timeline's sources on per band, and edit what its windows show at the source ([d119d5a](https://github.com/TimeToAlign/TimeLineEditor/commit/d119d5aee7bfdb41a856eaa5c1281cb22f4ad75e))
* **writers:** cut a rectangle of the canvas as the page and embed the fonts in SVG ([4286235](https://github.com/TimeToAlign/TimeLineEditor/commit/4286235ae276dd3615f91345e94d288bf2210166))
* **writers:** stroke a FlowMap's gap lines grey in the line's own stroke ([8f0be25](https://github.com/TimeToAlign/TimeLineEditor/commit/8f0be2540f0485d54d33d3ee3bd1f613f9c55780))
* **writers:** tell a refused TikZ font directory before writing ([b375d2e](https://github.com/TimeToAlign/TimeLineEditor/commit/b375d2e051d6d78a208ca89d803a0e0c39ef6123))
* **writers:** write symbols and volta brackets ([e75dc06](https://github.com/TimeToAlign/TimeLineEditor/commit/e75dc068835018fe75bec6474d47946801ed37b2))


### Bug Fixes

* **arranger,editor:** read the virtual kinds and the flow editor in every closed switch ([be2abec](https://github.com/TimeToAlign/TimeLineEditor/commit/be2abec51d9902c3c350912a0b584fd85c2376cb))
* **arranger:** a member of a group on a shared root moves unless the rules give a cycle ([fdfb208](https://github.com/TimeToAlign/TimeLineEditor/commit/fdfb208fef49cf38c16f3f57871e649a1d0e3253))
* **arranger:** an ancestor line lists no conversion map ([491a3cd](https://github.com/TimeToAlign/TimeLineEditor/commit/491a3cdfc2eae85e2ff30e2a8638a7d21f40d077))
* **arranger:** fall back to bisection where the resize extent shrinks ([fb301b8](https://github.com/TimeToAlign/TimeLineEditor/commit/fb301b81d27c55fed3a8108624068e11cfd6a0c7))
* **arranger:** give the flow list a fixed width with names on hover ([78d2e69](https://github.com/TimeToAlign/TimeLineEditor/commit/78d2e69f59f3f45a1170df56d1a4b938ed89df72))
* **arranger:** keep a cut name's flag opaque and under the pointer across redraws ([262263f](https://github.com/TimeToAlign/TimeLineEditor/commit/262263f2fb05f502126426b3edcf0ac7ee92b376))
* **arranger:** lay out and step an arranged matrix over the shown blocks only ([dc8e2d8](https://github.com/TimeToAlign/TimeLineEditor/commit/dc8e2d80b8cb5ca78c2fb1eb038523d170e3b491))
* **arranger:** move a reading at a seam to the run of the line holding it ([7928d55](https://github.com/TimeToAlign/TimeLineEditor/commit/7928d55481bfa4923870ebaea92f0ca79dba607b))
* **arranger:** move and step through the columns of an arranged block ([f494240](https://github.com/TimeToAlign/TimeLineEditor/commit/f4942404f96bf95ce8f93a7686e735b4ae766a7c))
* **arranger:** offer "Delete all" only where core accepts it ([af9b712](https://github.com/TimeToAlign/TimeLineEditor/commit/af9b7125a889b5b0bff93a9adc0ac0b1c4f9aa4e))
* **arranger:** put the Flow list beside the resize modes, one entry per FlowMap ([c728f91](https://github.com/TimeToAlign/TimeLineEditor/commit/c728f91e70085780ea11aa479c2467c9961bf00a))
* **arranger:** read an elision's part words beside a chunk index ([eb15540](https://github.com/TimeToAlign/TimeLineEditor/commit/eb15540e0b3c08c09ffc7461a10c5fb044381847))
* **arranger:** say why a gap the arrangement cuts is not deleted ([8cc05d9](https://github.com/TimeToAlign/TimeLineEditor/commit/8cc05d990bc035fb012034351227003a0c407215))
* **arranger:** state no other item's position where a block's items are arranged ([87c7b4d](https://github.com/TimeToAlign/TimeLineEditor/commit/87c7b4d11379c069cabfbf3d0ef153ef4cee7476))
* carry a coordinate on the coordinate label alone on ancestor lines ([54e97ab](https://github.com/TimeToAlign/TimeLineEditor/commit/54e97abd3e73997ea839a4bb6ac8d422029f0063))
* **client:** accept measure map rows that state no offset ([82431b7](https://github.com/TimeToAlign/TimeLineEditor/commit/82431b76db697b9c256aabb41cccfcd56156191a))
* **client:** refuse a part longer than a 32-bit length can state ([3ac7573](https://github.com/TimeToAlign/TimeLineEditor/commit/3ac7573b25bb268bd16f50484d57d825e438f0e3))
* **core:** a default measure-map row keeps its predecessor's stated offset 0 ([f5ee17e](https://github.com/TimeToAlign/TimeLineEditor/commit/f5ee17ed60722597a1fabc0266de03040d7fbd89))
* **core:** a row named by next joins its floating measure across a metre change ([c7fca07](https://github.com/TimeToAlign/TimeLineEditor/commit/c7fca07694cae69be05b77b2245d71602e387808))
* **core:** a rule within a group lies inside that group ([c122524](https://github.com/TimeToAlign/TimeLineEditor/commit/c12252461169c98eab392331054b3db7663cb7c3))
* **core:** count a skeleton's values in their axis's number type ([914d7c0](https://github.com/TimeToAlign/TimeLineEditor/commit/914d7c0b93211ef54c75fe1fad6afc7cd518405c))
* **core:** drop an ID that stops being an item from the manifest's item order ([f650782](https://github.com/TimeToAlign/TimeLineEditor/commit/f6507827516a9e643a9cae27f852ce591d353c09))
* **core:** drop unused prefixes from the [@context](https://github.com/context) a file states ([ce9e747](https://github.com/TimeToAlign/TimeLineEditor/commit/ce9e747dd1cd9178ded3ea2484776e7de73bc779))
* **core:** follow the manifest's item order in every reader of a block's items ([b11b3f6](https://github.com/TimeToAlign/TimeLineEditor/commit/b11b3f60209f43af87dc215c569786f5d3db3de3))
* **core:** join a bar split at a repeat sign into one floating measure ([2b837a4](https://github.com/TimeToAlign/TimeLineEditor/commit/2b837a4897741bf90fd2f8b3e8913b26465a645c))
* **core:** join a row that completes the bar before it into one floating measure ([b6d9bac](https://github.com/TimeToAlign/TimeLineEditor/commit/b6d9bac2ccb280e86aeca8af4b147ff98ef26b94))
* **core:** keep a prefix used only in element provenance in the held context ([a6bae2c](https://github.com/TimeToAlign/TimeLineEditor/commit/a6bae2c2ee2aadf6649dce8b78a0c2f587264cf3))
* **core:** let the flow-control editor style its own flow-control elements ([9d8fb54](https://github.com/TimeToAlign/TimeLineEditor/commit/9d8fb54cc9dd7af16fff087e45324ab06ef41979))
* **core:** list a jump's brackets for every volta destination ([2b369f6](https://github.com/TimeToAlign/TimeLineEditor/commit/2b369f6faab7aab43eed72eabbef00d47d9a8042))
* **core:** match alternate as a drawn region would in style and the editor guard ([e2a62ee](https://github.com/TimeToAlign/TimeLineEditor/commit/e2a62eed558875e179f55ed29917341abbc6eaa6))
* **core:** name FlowMaps and virtual timelines by their names in deletion refusals ([c64e0e3](https://github.com/TimeToAlign/TimeLineEditor/commit/c64e0e33aaa22ad0d19e05b68c4cb304d8fd42d5))
* **core:** read a manifest holding a top-level problems list as a manifest ([a06fae7](https://github.com/TimeToAlign/TimeLineEditor/commit/a06fae749af9122df994a2aed20faabca9b6d3ac))
* **core:** read a short first measure stating no offset as an anacrusis in floating measures ([3e261df](https://github.com/TimeToAlign/TimeLineEditor/commit/3e261df21fb67fee8d531a8e2cc568945ef871d4))
* **core:** read a symbol only from a manifestation the table holds ([5df5e9c](https://github.com/TimeToAlign/TimeLineEditor/commit/5df5e9c52d56e43eaab42ecc868e4f645f6e4b72))
* **core:** refuse . and .. in a manifest file's path, and name old locations outside the workspace's folder ([16f28c2](https://github.com/TimeToAlign/TimeLineEditor/commit/16f28c2d89ae95898e4c0ceb171fc55f502c5f14))
* **core:** remove a virtual timeline's elisions and named timestamps with it ([6e12d26](https://github.com/TimeToAlign/TimeLineEditor/commit/6e12d26995ba60e4958c3fd885ced4059ad06fb7))
* **core:** type a block's stacks as the schema does ([03b7a98](https://github.com/TimeToAlign/TimeLineEditor/commit/03b7a98e0407505ab271e294712c5f406f769f26))
* draw a group's lone ancestor card in that group when stacking from MatchClaims ([f1334fd](https://github.com/TimeToAlign/TimeLineEditor/commit/f1334fd963a3060bb9b1163e2d28ace356abcc26))
* draw a halo under a selected stroke, give the inspector the flag colours, compare the saved view by content ([b52b2a8](https://github.com/TimeToAlign/TimeLineEditor/commit/b52b2a84756ecd5d836407634ef9c19cb9fa9555))
* draw every stored elision added from the Elisions tab, and reduce the tab to what an elision needs ([5eac270](https://github.com/TimeToAlign/TimeLineEditor/commit/5eac270d404215a20b181edfef3e8d65686f2116))
* **editor:** a bundle's band switch reaches the bands that hold something ([9cb11d7](https://github.com/TimeToAlign/TimeLineEditor/commit/9cb11d7d97517f98c29f55cc5165ae5b190f433a))
* **editor:** a bundle's band switch settles in one press ([2251afa](https://github.com/TimeToAlign/TimeLineEditor/commit/2251afa7c971eb7d1e0d9bd6a0e5970473ec983c))
* **editor:** a group's and the bundle's band switches read every drawing of a band ([8fdcf12](https://github.com/TimeToAlign/TimeLineEditor/commit/8fdcf12f6316653bc2244decb0a81f28ba32a1ea))
* **editor:** decode location segments, skip macOS metadata in zips, list a server folder once ([4287829](https://github.com/TimeToAlign/TimeLineEditor/commit/4287829a4653af4bdab5ca468bb8ddb90e5e21fc))
* **editor:** export the canvas as drawn and copy within the press ([8c84a5a](https://github.com/TimeToAlign/TimeLineEditor/commit/8c84a5a68efdbda55697e3f8388661a397e71201))
* **editor:** find a lone manifest's root as TimeToShare's package_root_of does ([9a343c8](https://github.com/TimeToAlign/TimeLineEditor/commit/9a343c868408088550b9cb721b0118505a58aaed))
* **editor:** hide the Edit button where the canvas opens no editor ([a6d6856](https://github.com/TimeToAlign/TimeLineEditor/commit/a6d6856b77de704a74886702277827427b33875a))
* **editor:** import a folder of many manifests in one run ([a937128](https://github.com/TimeToAlign/TimeLineEditor/commit/a937128b1a11dc6d495f0c662e34a46e0cf35a83))
* **editor:** keep open editors when an import is refused as a duplicate ([699d814](https://github.com/TimeToAlign/TimeLineEditor/commit/699d81455d04eeb0d84b0ab460f725fa233ccd39))
* **editor:** load the font licences as text so the development server exports them ([1c1bd5c](https://github.com/TimeToAlign/TimeLineEditor/commit/1c1bd5c0f7c64d87df680d7c1d3741ca9b919454))
* **editor:** name the stored group ID in membership refusals; end-to-end tabs follow the Regions tab ([488c52d](https://github.com/TimeToAlign/TimeLineEditor/commit/488c52d90fcafae94b7a53f9ec6f4c4867c68e95))
* **editor:** offer a jump's volta fork in the Display toggles in place of its brackets ([579f2b8](https://github.com/TimeToAlign/TimeLineEditor/commit/579f2b832c1209c6bc478de5c94eef1965d3ae40))
* **editor:** offer Delete all only where the deletion question allows it ([bd49934](https://github.com/TimeToAlign/TimeLineEditor/commit/bd49934561311b636f718050390094580097b024))
* **editor:** read a root drawn once behind a side-by-side row as drawn once in the Elisions tab ([3d27523](https://github.com/TimeToAlign/TimeLineEditor/commit/3d275234fe267b95230ddd8189dbf0f506d368b9))
* **editor:** read a shared root as drawn once in every arrangement ([55779af](https://github.com/TimeToAlign/TimeLineEditor/commit/55779af4b56b7b65e550795e235184afc89d05ff))
* **editor:** read band presence from the drawing, define the selection colour once ([bdd7c20](https://github.com/TimeToAlign/TimeLineEditor/commit/bdd7c2022e3daea0ccb67319381b3da36c0910b8))
* **editor:** refuse an export naming files outside the package, hidden or unreadable ([89d3868](https://github.com/TimeToAlign/TimeLineEditor/commit/89d386830bc7aaf08ff47100177d5b3d8e6702a5))
* **editor:** refuse the Automatic switch whole when derived gaps cannot be stored ([477e0f5](https://github.com/TimeToAlign/TimeLineEditor/commit/477e0f5c20f2b5a9b94b7ed82afd1c60f51e480c))
* **editor:** send no part of a folder table a held file replaces, whichever block names it ([892fb6a](https://github.com/TimeToAlign/TimeLineEditor/commit/892fb6aea2450c2aa38ae4129027c13c079358f2))
* **editor:** show an ancestor card's rows when its root lies behind several frames ([c46bdce](https://github.com/TimeToAlign/TimeLineEditor/commit/c46bdce0d4c22b469053542c325ca9e1db0b76bb))
* **editor:** tell folders of one name apart and keep each workspace's grants its own ([9090605](https://github.com/TimeToAlign/TimeLineEditor/commit/909060594a8df3b740dc71099c22f364ef91a59a))
* **editor:** the Regions tab keeps its list while a listed region is selected ([01aee27](https://github.com/TimeToAlign/TimeLineEditor/commit/01aee276b119d44c0d8ab1d5d24ca6c1b116d6ea))
* keep hidden blocks out of the selection and out of arranged arrow steps ([3b98338](https://github.com/TimeToAlign/TimeLineEditor/commit/3b983383395ca069263aca05259363d66f17fa78))
* **layout:** a line in a window inherits its source's maps ([1cdde35](https://github.com/TimeToAlign/TimeLineEditor/commit/1cdde355cce4ad5b1ac12f24f3eb8e840dfb65a7))
* **layout:** a map drawn once per piece crosses a gap by its own piece's span ([d753b7a](https://github.com/TimeToAlign/TimeLineEditor/commit/d753b7a945884399631702ac37de6cdc76e206b9))
* **layout:** a rule within a group shows no band explicitly ([338be77](https://github.com/TimeToAlign/TimeLineEditor/commit/338be7714c0a018ec301f3954f2b1ff937b8276b))
* **layout:** an ancestor line's axis lists no map ([888803b](https://github.com/TimeToAlign/TimeLineEditor/commit/888803bb6101ce499d81118ccf46f775d4e36a7b))
* **layout:** cascade a leader only for a label beyond its first tier ([94937ee](https://github.com/TimeToAlign/TimeLineEditor/commit/94937ee7ddea351bbdd397c51f7336db5d713b4c))
* **layout:** draw a root of any unit shared by stacked groups once, each group at its offset ([4db9241](https://github.com/TimeToAlign/TimeLineEditor/commit/4db9241092ab9a9e9e93ac7720423c2b9e96fe33))
* **layout:** draw a root shared by stacked groups once, one card behind them all ([f358a1f](https://github.com/TimeToAlign/TimeLineEditor/commit/f358a1f4ae163079f515a76b03e8cc41d9e183db))
* **layout:** draw every seconds frame at one scale and keep a root's elision mode there ([29c29b0](https://github.com/TimeToAlign/TimeLineEditor/commit/29c29b0277afead072b7785a48518b4d480fbd20))
* **layout:** draw the roots of a vertical arrangement at one scale, left-aligned ([0f4b5cb](https://github.com/TimeToAlign/TimeLineEditor/commit/0f4b5cb48a9d1c097c4141f04fb9ee9de3ef841b))
* **layout:** draw the seconds of a vertical arrangement at one scale behind their frames ([9cbea31](https://github.com/TimeToAlign/TimeLineEditor/commit/9cbea317d569df89bee5b36117a7fc9d77aef349))
* **layout:** give a line drawn with a run once one axis per run ([1fa2468](https://github.com/TimeToAlign/TimeLineEditor/commit/1fa246890bfe2323b6c25108f226a4bab484379f))
* **layout:** keep the ancestor card of every group standing off a shared root's line ([8f8ce86](https://github.com/TimeToAlign/TimeLineEditor/commit/8f8ce86a3bebfdc7de5c6c67855a8d31558e251c))
* **layout:** keep the boundary's reserved half-height k for reach, bands and labels ([e03562d](https://github.com/TimeToAlign/TimeLineEditor/commit/e03562d7abb97f7ae2ad19134b4e84be35da7e9c))
* **layout:** name a root drawn once behind several groups by itself, not by the first group's member ([99b7334](https://github.com/TimeToAlign/TimeLineEditor/commit/99b733462e5f63c2ea7eb2ed6d0810ca2903b820))
* **layout:** never cut a group's title ([452cce1](https://github.com/TimeToAlign/TimeLineEditor/commit/452cce1ce5436c717fd9b638994ad80c9d0a89da))
* **layout:** place a side-by-side row whose items hang on no root ([50229d1](https://github.com/TimeToAlign/TimeLineEditor/commit/50229d1d2c6e8e4154e2ff07d7af93a07b9ac792))
* **layout:** stand a group's cards at the shared scale one under another above its frame ([a756a99](https://github.com/TimeToAlign/TimeLineEditor/commit/a756a995f883bcf52b53c41424bdf478f9e416cf))
* **layout:** stand a stack's items at the x of its hanging item in a column ([b472e2b](https://github.com/TimeToAlign/TimeLineEditor/commit/b472e2b974424f4f11af023396a67f7f8f5afaf7))
* **layout:** start a card drawn once below the line of a higher one it shares groups with ([4fc60e8](https://github.com/TimeToAlign/TimeLineEditor/commit/4fc60e8c4353990128646ba5da59004c7d538bfb))
* let a band list's display press pass inside the flow-control editor ([92b7fc9](https://github.com/TimeToAlign/TimeLineEditor/commit/92b7fc9bb1350f505876b7f757af37ce1c8285b7))
* move a one-frame ancestor card by its frame, compare the autosaved view by content ([16cf2ea](https://github.com/TimeToAlign/TimeLineEditor/commit/16cf2ea1e02afac9e22cd1171769f724df2937b6))
* pan a Shift wheel horizontally under every user agent ([c91d735](https://github.com/TimeToAlign/TimeLineEditor/commit/c91d735b9dc5f8ed121a86778bf81ed914fa7598))
* place a row's card right of the flow editor's pane ([15d75a0](https://github.com/TimeToAlign/TimeLineEditor/commit/15d75a008cd60ad13feb04973db82a5accd67d81))
* preview with the store's minter and name minted IDs only through results ([5c86ef0](https://github.com/TimeToAlign/TimeLineEditor/commit/5c86ef0e74feb3f5ed99bb86d6d3d33d4d592e74))
* read a manifest without MatchStamps as holding none in the side-effect guard ([bd73890](https://github.com/TimeToAlign/TimeLineEditor/commit/bd73890158f984a73d51df8bd5fc0c0e67fa1463))
* read a package's shared MatchClaim table as each manifest's rows ([be6175d](https://github.com/TimeToAlign/TimeLineEditor/commit/be6175d9512fef64d445ffb194cd4db9fb8cd65e))
* read virtual group members and virtual axes wherever a group or an axis is asked ([f99dbcb](https://github.com/TimeToAlign/TimeLineEditor/commit/f99dbcb9c330c2fec0138057ef4fe58fd27d8c8d))
* refuse foreign rows without a MatchClaim resource and keep blocks sharing a table in step ([fb2da3f](https://github.com/TimeToAlign/TimeLineEditor/commit/fb2da3f71255a2e25442e6aad301e6534400b3d6))
* **server:** ask for a registry's tables only for a manifest no package.yaml lists ([02db452](https://github.com/TimeToAlign/TimeLineEditor/commit/02db452d46728b251ce46516e682da0ea13dbf15))
* **server:** carry no hidden file and never ask for a source file no request can state ([1284abe](https://github.com/TimeToAlign/TimeLineEditor/commit/1284abeaafd6fe55cedcf9fcf5692efbb01d41e0))
* **server:** compose packages from a registry without vanished_in or in parts ([1149a15](https://github.com/TimeToAlign/TimeLineEditor/commit/1149a15b0da1fc56862cd80c64ca766fb2f4e87d))
* **server:** draw every MatchClaim of two nodes on two distinct timelines ([4774923](https://github.com/TimeToAlign/TimeLineEditor/commit/47749238da462e6629afd33a1bac8493f8734042))
* **server:** keep every file of an exported package inside the server's temporary folder ([49a9ac8](https://github.com/TimeToAlign/TimeLineEditor/commit/49a9ac8486e19b3c6b48aa929dce9b25c8d3aaf1))
* **server:** open a manifest in the package that lists it, refuse a root without a name ([8073676](https://github.com/TimeToAlign/TimeLineEditor/commit/8073676b9a5b4b2ca054e57bf7eaf99ceade65a4))
* **server:** read a MatchClaim's provenance from its row alone ([bd28fea](https://github.com/TimeToAlign/TimeLineEditor/commit/bd28fea3066206cbec82f300c316d6bf806e9d16))
* **server:** resolve MatchClaim sides that name a virtual timeline ([311d08b](https://github.com/TimeToAlign/TimeLineEditor/commit/311d08b122611a003ff31f7eb39d7d83f3b28b49))
* **server:** seed the IDs the flow-maps route writes from its request ([4c95efd](https://github.com/TimeToAlign/TimeLineEditor/commit/4c95efdd2762173bb8a5c5af4d0d819d5fbac224))
* **server:** state the membership rule when refusing a MatchClaim of another manifest ([eefbfa5](https://github.com/TimeToAlign/TimeLineEditor/commit/eefbfa55455207373823c30076e49a7c515a559a))
* **server:** write a composed package's registry to tables/registry.parquet ([3cdf97c](https://github.com/TimeToAlign/TimeLineEditor/commit/3cdf97ccbcb99e2ecec9ebdbde0d1a46086366d3))
* show an empty band from the band list's Visible box ([37db5d7](https://github.com/TimeToAlign/TimeLineEditor/commit/37db5d78656a85303f923c2698b2ca5d0405f7e2))
* the Edit button selects what the opened editor shows chosen; selection colours through one token ([4b64351](https://github.com/TimeToAlign/TimeLineEditor/commit/4b643514abc3388368f426bdd6438c8a7887a2cb))
* treat elisions on virtual timelines as card or group elisions everywhere ([bee8a05](https://github.com/TimeToAlign/TimeLineEditor/commit/bee8a0567de28641a9f6a64c022d32580f97e7d5))
* **writers:** write a drawing element by element so a large one does not exhaust the call stack ([904285f](https://github.com/TimeToAlign/TimeLineEditor/commit/904285f51bd2bb78d0ad9df1774c2c49009955e4))


### Performance Improvements

* **arranger:** answer coordinate readings and removal previews from indexes ([a218731](https://github.com/TimeToAlign/TimeLineEditor/commit/a218731ac82a9d6b61f97eddee027d47aa4b8261))
* **arranger:** follow a resize at the pointer, lay it out only at rest ([4532cf5](https://github.com/TimeToAlign/TimeLineEditor/commit/4532cf5a133f5c089e8f5f7354e8fb2dafa79ca0))
* **arranger:** lay out a resting resize only where it changes ([615784d](https://github.com/TimeToAlign/TimeLineEditor/commit/615784df634e1c5e891473bbacac6fe743e6a052))
* **arranger:** read a selection's affected addresses and its region from per-manifest indexes ([803895b](https://github.com/TimeToAlign/TimeLineEditor/commit/803895b37365d38b620265dd78e30c235a59032b))
* **arranger:** read every anchor of a card through one index of its members ([23cc4ab](https://github.com/TimeToAlign/TimeLineEditor/commit/23cc4abaeae309a9601e8d8b3fbbb36a473ae0ed))
* **arranger:** read what a selection reads of a manifest while the browser is idle ([2d70393](https://github.com/TimeToAlign/TimeLineEditor/commit/2d703938deb9dee0253efc9d0140399227e528d2))
* **arranger:** redraw a block node's elements only where a change reaches them ([a43a05e](https://github.com/TimeToAlign/TimeLineEditor/commit/a43a05ee4af90672f25db43e8aed01f71e9ee1d0))
* **arranger:** set the canvas zoom on the marks and ribbons alone ([c2305e8](https://github.com/TimeToAlign/TimeLineEditor/commit/c2305e83b6cded870423ac424556eefe8e1c280a))
* **arranger:** write a selection's flags onto the elements it changes, rendering none ([2a5c38f](https://github.com/TimeToAlign/TimeLineEditor/commit/2a5c38f7ae3a209e7746bd0cff2491e63fe6b235))
* **arranger:** zoom the marks on their own layer and render a block's elements where the view reaches them ([bb0060b](https://github.com/TimeToAlign/TimeLineEditor/commit/bb0060b63b1ec69b721c0561cda3e8b91bab7fa2))
* bound the views the store holds, read membership verdicts once, glow without filters ([c705c81](https://github.com/TimeToAlign/TimeLineEditor/commit/c705c81be74df81bfe30c490bcb3c6b82d2e1f0e))
* **core:** answer removals from an index per manifest and list a drawing's elements once ([9eeccc4](https://github.com/TimeToAlign/TimeLineEditor/commit/9eeccc49b2b05452065457e073f151ea46e26ed6))
* **core:** check a command's manifest through a validator that remembers what it read ([4891cdb](https://github.com/TimeToAlign/TimeLineEditor/commit/4891cdb6f826ef133031452d55424ee8d09d04d8))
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
* **editor:** read the Properties tab's band controls from an index of the manifest's element keys ([95e7fa4](https://github.com/TimeToAlign/TimeLineEditor/commit/95e7fa4a8762a3100a8f63854427351f92a75367))
* **layout:** draw a block's size request from its drawing without one ([1af396c](https://github.com/TimeToAlign/TimeLineEditor/commit/1af396c77095f4f2371fe450b1c581734e55c179))
* **layout:** keep each card's traversal and level 0 across lengths ([d99180a](https://github.com/TimeToAlign/TimeLineEditor/commit/d99180a847bc53d27b8f1eba064a5d5405346c0a))
* **layout:** keep each line's band contents across lengths ([102fbc4](https://github.com/TimeToAlign/TimeLineEditor/commit/102fbc4acc5f3906b20a479488e5a522362e5921))
* **layout:** keep the axes' spans and the stored-elision check per traversal ([8905844](https://github.com/TimeToAlign/TimeLineEditor/commit/8905844c44e23be6475975da6a251587c3ad3cbb))
* **layout:** keep the cascade across draws and find each key's rules by its signature ([4615525](https://github.com/TimeToAlign/TimeLineEditor/commit/4615525969ec1e320d3006d1c3c74944271eef68))
* **layout:** read a drawn line by its key from a map kept per drawing ([8050a91](https://github.com/TimeToAlign/TimeLineEditor/commit/8050a91b952bf3712395cc7b5c8405ed9e2c0300))


### Code Refactoring

* adjacent rows with one measure number form one floating measure ([bfcf3a1](https://github.com/TimeToAlign/TimeLineEditor/commit/bfcf3a1def1b1090b72d05c68837801cca9df5d4))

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
