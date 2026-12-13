/*
 * Nidhogg battle score (pure data) for adaptive-bgm/engine.js. Track: "Vitas - Corrodens Pestis" stems (FLAC 48 kHz).
 * Every position is written as the approved 48 kHz SAMPLE index (copied from tools/nidhogg-music: assets/cue-sheet.json,
 * assets/fight-graph.json, analysis/crystal-*.json, listen/app.js, listen/crystal.js) and converted to SECONDS here
 * (S(x) = x / 48000). The engine only ever sees seconds, so it works at any context rate.
 * BAR_SAMPLES / BEAT_SAMPLES / jump sets are generated from cue-sheet.json and fight-graph.json (do not hand-edit).
 */
const SRC_RATE = 48000;
const S = (x) => x / SRC_RATE;
const Sa = (a) => a.map(S);
const J = (l) => l.map(j => ({ ...j, from: S(j.from), to: S(j.to) }));

/** Approved points, 48 kHz samples. */
export const NIDHOGG_SAMPLES = {
  total: 12378189,                        // cue-sheet totalSamples (257.879 s)
  loopA: [2645972, 6596719],          // cue-sheet sections.loopA = candidate "preBreak2" (55.124..137.432 s)
  loopB: [9104284, 11778661],         // cue-sheet sections.loopB (189.673..245.389 s)
  breakdown: 6761376,                    // fight-graph regions.breakdown.start
  build: 8094198,                        // fight-graph regions.build.start = crystal.js TR_BUILD_START
  climax: 8239296,                       // fight-graph regions.build.end = crystal.js TR_CLIMAX (climax downbeat)
  word: 6814683,                        // analysis/crystal-word-start.json wordStart (first sung word)
  choirStart: 6839593,                  // analysis/crystal-points.json choirStart
  hand: 7419360,                        // crystal.js HAND_SAMPLE (choir leaves, orchestra downbeat)
  crystalLoop: [7454400, 7783776],      // analysis/crystal-loop-candidates.json loops[0] "steady loop 1"
  riseFrom: 6430720,                    // crystal.js trRiseStart(): 8 beats before the beat nearest loop A's end
  phraseDownbeat: 6759600,              // analysis/crystal-phrases.json downbeatSamples[0] (140.825 s): crystal.js BEDB's D
  otherFrom: 6798000,                   // D + BEDB.otherFromS 0.8 s: the orchestra's lead-in into the first word starts here
  // Battle start / victory landmarks: analysis/start-end-landmarks.json (scripts/start_end_landmarks.py, attack = max slope
  // of the 2 ms envelope near the onset-strength peak). 2026-12-08.
  introHit: 12079,                      // 0.252 s: the track's first hit (drums, the intro's strongest onset)
  introSwellHit: 835361,                // 17.403 s: the hit that ends the choir + orchestra swell (14-17 s)
  introStrings: 1247171,                // 25.983 s: the strings come back in after the quiet (rise into the entrance)
  introEntrance: 1399119,               // 29.148 s: bass + orchestra entrance (bass onset 15.0, the intro's strongest)
  introLeadIn: 2480105,                 // 51.669 s: the drum hit that leads into loop A (3.46 s before it)
  endingBar: 11964500,                  // 249.260 s: the last bar line (the music breaks off, then the final hit)
  finalHit: 12024811,                   // 250.517 s: the track's final hit (drums 17.3, mix 12.3); tail to -60 dBFS by 256.15 s
  // Victory "silence, then the choir on the explosion" (user 2026-12-08): analysis/victory-choir.json
  // (scripts/victory_choir.py: vocals RMS + pyin pitch per bar / 0.1 s) and the beat-level jump check in the handoff
  // tools/handoffs/nidhogg-music-victory-silence-choir.md. All on BEAT_SAMPLES / BAR_SAMPLES.
  choirEntrance: 10504150,              // 218.836 s: beat before the choir's big entrance (219.40 s, the strongest vocal onset of the end, after 2.7 s without choir)
  choirLoud: 10833223,                  // 225.692 s: G#5 arrives, the LOUDEST choir of the end (vocals -16 dBFS, held to 227.1 s)
  choirLoudJumpFrom: 10908041,          // 227.251 s: the breath after the G#5 (bar 226.981 + 0.27 s) ...
  choirLoudJumpTo: 11648386,            // 242.675 s: ... same place in bar 242.405 (10 bars on, low choir), then the ending phrase
  choirTopEntry: 10750746,              // 223.974 s: beat of the choir's D#5 re-attack (onset 7.7) that climbs to the top note
  choirTop: 11080098,                   // 230.835 s: A5 arrives, the HIGHEST sung note of the end (held to 231.4 s)
  choirTopJumpFrom: 11306632,           // 235.555 s: bar line, low choir (-24 dBFS) ...
  choirTopJumpTo: 11635426,             // 242.405 s: ... bar line 4 bars on, low choir (-24 dBFS); the next 4 beats match (chroma 0.92)
  endPhraseEntry: 11573847,             // 241.122 s: beat with the low choir's re-attack (241.2 s) before the ending phrase
  endPhrase: 11690880,                  // 243.560 s: the ending's last choir phrase starts (after a breath, vocal onset 7.7)
  endCrest: 11902642,                   // 247.972 s: B4 arrives, the crest of the ending phrase (swells to -16 dBFS at 248.3 s, held to 249.05 s)
  // Victory entry candidates (user 2026-12-08: "the restart has no build-up"). 1-10 ms stem envelopes, handoff
  // tools/handoffs/nidhogg-music-victory-entry.md. The choir sings without a gap from 219.4 s to 243.42 s; its only breath
  // before the crest is 243.42-243.58 s (vocals -40 dBFS).
  endProper: 11778661,                  // 245.389 s: the ending proper = point 1 of NIDHOGG_ENDING_STARTS (loop B's last bar line, full band, the choir holding D3); 'on the shatter' enters here with a 10 ms attack
  endPickupIn: 11684064,                // 243.418 s: voice start, 12 ms before ...
  endPickup: 11684640,                  // 243.430 s: ... the drum + bass pickup inside the choir's breath (drums -38 -> -15, bass -33 -> -13 dBFS by 243.442 s), 0.13 s before the phrase
  lowChoirPickupIn: 11283552,           // 235.074 s: voice start, 12 ms before ...
  lowChoirPickup: 11284128,             // 235.086 s: ... the drum + orchestra pickup hit (beat 4, the loudest mix frame of the region, -7.8 dBFS) into bar 235.555, where the choir changes chord (C# -> D minor) and the 4-bar low-choir group starts
};
const N = NIDHOGG_SAMPLES;
const BAR_SAMPLES = [31765,110899,187246,265265,341333,422975,505452,588765,665112,741460,815856,897498,979139,1061616,1144094,1226014,1308770,1385953,1452269,1524158,1596883,1667936,1740661,1827596,1905337,1987814,2070291,2152211,2234967,2317166,2399643,2481842,2564319,2645960,2728159,2810915,2893392,2975033,3057511,3139431,3222187,3304107,3386584,3469061,3551817,3633737,3715936,3798692,3880333,3962253,4044452,4127208,4209685,4291884,4374361,4457395,4538479,4621235,4702598,4785633,4867553,4950309,5032507,5114706,5196626,5279660,5361302,5443779,5525978,5608734,5691211,5775639,5855887,5938085,6020005,6100811,6184403,6266323,6349357,6430720,6513197,6595953,6679545,6760908,6840041,6925584,7002488,7089145,7170786,7255771,7335741,7417940,7500974,7583451,7664814,7747013,7830047,7912246,7993330,8074971,8158285,8241319,8312651,8395407,8472590,8544479,8621662,8703582,8776028,8858227,8940147,9022624,9105101,9176990,9259189,9334143,9413834,9496033,9578510,9660709,9743186,9825663,9907026,9989782,10072259,10154179,10236378,10318855,10401054,10483531,10565730,10648207,10730127,10812604,10895081,10977837,11059479,11141677,11223319,11306632,11387716,11471029,11553785,11635426,11717904,11800102,11882022,11964500];
const BEAT_SAMPLES = [11981,31765,51548,71332,90836,110899,130403,150187,168298,187246,207586,227091,246596,265265,282540,300931,320993,341333,361953,383408,404027,422975,442758,465049,484275,505452,526907,546691,567310,588765,607434,626660,645886,665112,682667,702729,722791,741460,759850,777961,796630,815856,835640,856259,876878,897498,917560,938179,958798,979139,999758,1020656,1040718,1061616,1082236,1102855,1123196,1144094,1164156,1185054,1205673,1226014,1246354,1267252,1287872,1308770,1329389,1349730,1370349,1385953,1400721,1421340,1436665,1452269,1473445,1493786,1508275,1524158,1544777,1559545,1575427,1596883,1616945,1632270,1647595,1667936,1682982,1698865,1720041,1740661,1770754,1791652,1810042,1827596,1844872,1864098,1885275,1905337,1927070,1947133,1968030,1987814,2008990,2029331,2049950,2070291,2092025,2111808,2132149,2152211,2173666,2194007,2214626,2234967,2255586,2276206,2296825,2317166,2338064,2358683,2379302,2399643,2420262,2441160,2462058,2481842,2502740,2523359,2543700,2564319,2584660,2605558,2625898,2645960,2666858,2687478,2707818,2728159,2748778,2769398,2790017,2810915,2831534,2852153,2872773,2893392,2913733,2934073,2954693,2975033,2996210,3016551,3036891,3057511,3078409,3099028,3119090,3139431,3160050,3180669,3201567,3222187,3242806,3263704,3284323,3304107,3325005,3345345,3365686,3386584,3407761,3427544,3448442,3469061,3489402,3510021,3530919,3551817,3572436,3592777,3613118,3633737,3654356,3675254,3695595,3715936,3736834,3758289,3778072,3798692,3819032,3839652,3859992,3880333,3900952,3921850,3942191,3962253,3983430,4003770,4024668,4044452,4065628,4085969,4106310,4127208,4148106,4168168,4189344,4209685,4230583,4250645,4271264,4291884,4312781,4332844,4353741,4374361,4394701,4416435,4438448,4457395,4478015,4496962,4518417,4538479,4559377,4579997,4601173,4621235,4642691,4662474,4682536,4702598,4724332,4744394,4765013,4785633,4806531,4827150,4847491,4867553,4888729,4908791,4929689,4950309,4971485,4991826,5012167,5032507,5053962,5073746,5094365,5114706,5136161,5156223,5176564,5196626,5217245,5238143,5259320,5279660,5300558,5320899,5341797,5361302,5382757,5403655,5423160,5443779,5464677,5485296,5505916,5525978,5547712,5567774,5587836,5608734,5629353,5649972,5670870,5691211,5712387,5733007,5753905,5775639,5795422,5815484,5836103,5855887,5874834,5897125,5918023,5938085,5957869,5979324,5999665,6020005,6040067,6061244,6081306,6100811,6123102,6143443,6164062,6184403,6203907,6225363,6245703,6266323,6288057,6307840,6328181,6349357,6369419,6390317,6410101,6430720,6451618,6472237,6493135,6513197,6534653,6554715,6575613,6595953,6616851,6638585,6658368,6679545,6700164,6721062,6740567,6760908,6781248,6800196,6820815,6840041,6860103,6882395,6905243,6925584,6944253,6963200,6982705,7002488,7024779,7048464,7069083,7089145,7108650,7127876,7149331,7170786,7191406,7212861,7234873,7255771,7276391,7295060,7314843,7335741,7355246,7375308,7395927,7417940,7439673,7461129,7482027,7500974,7522429,7543327,7564504,7583451,7602956,7623018,7643916,7664814,7687105,7708003,7726672,7747013,7767632,7789366,7808871,7830047,7850388,7871007,7891348,7912246,7932587,7952649,7972989,7993330,8013949,8033176,8053516,8074971,8094198,8114260,8137108,8158285,8177789,8200638,8220700,8241319,8261660,8282001,8297326,8312651,8333270,8353890,8374787,8395407,8415747,8436367,8456707,8472590,8487915,8508534,8528875,8544479,8559525,8580423,8600764,8621662,8642281,8662622,8682963,8703582,8724480,8741756,8759589,8776028,8796369,8816988,8837886,8858227,8878846,8899187,8920085,8940147,8961045,8981386,9002284,9022624,9043244,9064141,9084482,9105101,9120705,9136309,9156371,9176990,9197888,9219065,9238848,9259189,9279808,9299592,9316589,9334143,9352255,9372595,9392936,9413834,9434453,9454794,9475413,9496033,9516373,9537271,9557612,9578510,9598851,9619749,9640647,9660709,9681328,9702504,9722288,9743186,9763805,9784424,9804765,9825663,9845725,9866902,9887242,9907026,9928202,9949100,9969441,9989782,10010401,10031020,10051082,10072259,10092600,10112940,10133560,10154179,10174798,10195696,10215758,10236378,10256997,10277895,10298514,10318855,10339474,10360372,10380434,10401054,10421673,10442292,10462633,10483531,10504150,10525048,10545389,10565730,10586349,10606690,10627587,10648207,10668547,10689167,10709507,10730127,10750746,10771365,10791985,10812604,10833223,10854121,10874462,10895081,10915701,10936599,10956939,10977837,10998178,11018519,11038859,11059479,11080098,11100717,11121058,11141677,11162575,11182916,11203257,11223319,11244774,11265393,11286291,11306632,11326973,11347592,11368211,11387716,11409171,11429512,11450410,11471029,11491370,11511989,11533166,11553785,11573847,11594466,11614807,11635426,11656046,11676665,11697284,11717904,11738523,11758864,11779204,11800102,11820722,11841062,11861960,11882022,11902642,11923540,11943044,11964500,11983726,12003788,12025522];

/** Mix modes. stemDb = [drums, bass, vocals(choir), other(orchestra)], <= -60 = off; otherPeakDb = 2800 Hz peaking cut on 'other'. */
export const NIDHOGG_MODES = {
  // listen/app.js MODES (user-approved turn mixes)
  'menu':       { stemDb: [-8, -4, -18, -2], lowpassHz: null, reverbWet: 0.12, busDb: -6, otherPeakDb: -6 },
  'menu-high':  { stemDb: [-8, -4, -4, -2],  lowpassHz: null, reverbWet: 0.12, busDb: -6, otherPeakDb: -6 },
  'low':        { stemDb: [-6, -3, -18, -2], lowpassHz: null, reverbWet: 0.08, busDb: -2, otherPeakDb: -6 },
  'calm-choir': { stemDb: [-3, 0, -8, 0],    lowpassHz: null, reverbWet: 0.15, busDb: -1 },
  // preview/engine.js DEFAULT_MODES.dragon (= 'full' in listen/crystal.js)
  'dragon':     { stemDb: [0, 0, 0, 0],      lowpassHz: null, reverbWet: 0,    busDb: 0 },
  // listen/crystal.js MODES (Crystal Round). crystal-inst / -menu = the pre-Army percussion + bass loop: CLEAR since 2026-12-13 (user
  // picked clip 16b: no 2.5 kHz lowpass, no reverb; was lowpassHz 2500, reverbWet 0.25).
  'crystal-menu':      { stemDb: [-4, -2, -3, -2],  lowpassHz: null, reverbWet: 0,    busDb: -3, otherPeakDb: 0 },
  'crystal-inst':      { stemDb: [1, 2, -80, -80],  lowpassHz: null, reverbWet: 0,    busDb: 0,  otherPeakDb: 0 },
  'crystal-inst-menu': { stemDb: [-3, 0, -80, -80], lowpassHz: null, reverbWet: 0,    busDb: -3, otherPeakDb: 0 },
  // The post-Army Crystal Round (loop B) mix, user-approved clip "15b" (2026-12-13; handoff tools/handoffs/crystal-postarmy-mix-15b.md):
  // drums + bass at 0 dB, the choir far back (-12 dB) behind a 280 Hz highpass and a -4 dB cut at 3.5 kHz (the separated choir has AI-separation
  // residue that is exposed when heard alone), orchestra off, no reverb. (Name kept from the old "choir alone" mix.) Reached through choir_alone_in
  // below; the two knee modes are its fade stages: drums/bass 0, orchestra -30, choir -6 and half the vocals filter, so the fade never dips
  // (reverb 0.1 on the way out and 0.06 on the way back, as before).
  'crystal-choir':     { stemDb: [0, 0, -12, -80], lowpassHz: null, reverbWet: 0, busDb: 0, otherPeakDb: 0, vocalsHpHz: 280, vocalsPeakDb: -4 },
  'crystal-choir-out': { stemDb: [0, 0, -6, -30], lowpassHz: null, reverbWet: 0.1,  busDb: 0, otherPeakDb: 0, vocalsHpHz: 140, vocalsPeakDb: -2 },
  'crystal-choir-in':  { stemDb: [0, 0, -6, -30], lowpassHz: null, reverbWet: 0.06, busDb: 0, otherPeakDb: 0, vocalsHpHz: 140, vocalsPeakDb: -2 },
  // The Oath's muddy / echoing fade (partial: the stems and the bus stay as they are, only the filter and the reverb move)
  'oath-muddy-in':     { partial: true, lowpassHz: 450, reverbWet: 0.7 },
  'oath-muddy-deep':   { partial: true, lowpassHz: 180, reverbWet: 0.95 },
  // oath-v4: the choir alone, MUDDY (the end of the fade's filter + reverb, bus open) when the eyes open; within ~2.5 s it eases to the
  // lighter 'oath-choir-echo' (voices intelligible, distant + washed) and HOLDS that until the first heartbeat (the heroes coming to
  // their senses). The echo clears INSIDE stage 1 of the band's return: 'oath-band-1' (clean; bass + orchestra), then 'dragon' (drums).
  'oath-choir-muddy':  { stemDb: [-80, -80, 0, -80], lowpassHz: 180, reverbWet: 0.95, busDb: 0, otherPeakDb: 0 },
  'oath-choir-echo':   { stemDb: [-80, -80, 0, -80], lowpassHz: 1000, reverbWet: 0.8, busDb: 0, otherPeakDb: 0 },
  'oath-band-1':       { stemDb: [-80, 0, 0, 0], lowpassHz: null, reverbWet: 0, busDb: 0, otherPeakDb: 0 },
  // listen/crystal.js TR_FAR (start of the 'rise' return only)
  'return-far':        { stemDb: [0, 0, 0, 0],      lowpassHz: 1200, reverbWet: 0.25, busDb: -14, otherPeakDb: 0 },
  // Battle end candidates (2026-12-08, not judged yet)
  'victory-tail':      { stemDb: [0, 0, 0, 0],      lowpassHz: null, reverbWet: 0.3,  busDb: 0,   otherPeakDb: 0 },   // victory B: the final hit with a reverb tail
  'drain-1':           { stemDb: [-80, 0, 0, 0],    lowpassHz: null, reverbWet: 0,    busDb: 0,   otherPeakDb: 0 },   // defeat A: drums out
  'drain-2':           { stemDb: [-80, 0, 0, -80],  lowpassHz: null, reverbWet: 0.06, busDb: 0,   otherPeakDb: 0 },   // ... orchestra out
  'drain-3':           { stemDb: [-80, -80, 0, -80], lowpassHz: null, reverbWet: 0.12, busDb: 0,  otherPeakDb: 0 },   // ... bass out: the choir alone
  'defeat-bed':        { stemDb: [-80, -2, -12, -6], lowpassHz: 420, reverbWet: 0.3, busDb: -14, otherPeakDb: 0 },   // defeat B: low, filtered bed
  // Victory soft stop (2026-12-08, not judged): partial modes (engine _partialVals) keep whatever mix plays at the blow.
  'victory-knock':     { partial: true, reverbWet: 0.6 },                    // the reverb send opens on the playing mix ...
  'victory-knock-out': { partial: true, stemDb: [-80, -80, -80, -80] },      // ... then the stems fall away (dB-linear) into it
};
NIDHOGG_MODES.full = NIDHOGG_MODES.dragon;   // crystal.js name
/** Turn fades (listen/app.js UP_S / DOWN_S). */
export const NIDHOGG_FADES = { upS: 0.3, downS: 0.6 };
/** listen/crystal.js CHOIR_OUT: after the choir leaves, a requested mix maps to its choir-out twin. */
const CHOIR_OUT = { 'crystal-menu': 'crystal-inst-menu', 'full': 'crystal-inst', 'dragon': 'crystal-inst' };
const HANDOVER = { atMusic: S(N.hand), rampS: 0.45, map: CHOIR_OUT, fallback: 'crystal-inst' };
/** crystal.js wordIn: vocals + bass fade in over 30 ms from the word; drums + other from choirStart over 0.5 s. */
const WORD_IN = [{ stems: [1, 2], durS: 0.03 }, { stems: [0, 3], atMusic: S(N.choirStart), durS: 0.5 }];
const ROAR = 11.35, CORE = 3.6, XF = 0.04, G128 = 128 / SRC_RATE;   // crystal.js RET.roar / RET.core / TR_XF_S; +128 frames stop guard
const LATER = { fadeFrom: 0.2, fadeS: 3.0, mid: 3.7, crystal: 4.3, round: 5.8 };   // crystal.js LATER (+ the 3.7 s mid-silence mix point)
const SHOW = { gone: 7.0, choir: 13.2, choirLong: 17.891 };                       // crystal.js SHOW (seconds after the kill blow)
/**
 * Step 3d: the choir-alone Crystal Round (listen/battle-flow.js CC + SHOW, user-approved). Fade times as the page has them:
 * out = 1.8 s ending ON the crystal's pop (LATER.crystal): a 1.4 s knee (everything but the choir to -30 dB), then 0.4 s to the
 * choir alone; in = 2.0 s ending ON the roar (ROAR): a 0.3 s knee, then 1.7 s up to the dragon mix. retS = the return show's
 * length (page SHOW.ret): the normal turn mix resumes after it.
 */
const RETURN_SHOW_S = 15.75;   // the return show's length (nidhogg-return.js returnPlan().end, page SHOW.ret): the turn mix resumes after it
const CHOIR_ALONE = { outS: 1.8, outKneeS: 1.4, inS: 2.0, inKneeS: 0.3, retS: RETURN_SHOW_S };
/**
 * The return show's two lengths (nidhogg-return.js returnPlan(): the FIRST return is full, every repeat return is the short
 * plan { len 1.5, pause 1 }). roar = the roar beat (plan.pierce), core = the core's end (plan len), end = the show's end
 * (plan.end), mode / bus = the turn-silence mix points inside the fade. The return hook reports beats { roar, end }; the
 * director picks the short twins by beatNear(roar, RET_SHORT.roar). No beats = the full show, exactly as before.
 */
export const RET_FULL = { roar: ROAR, core: CORE, end: RETURN_SHOW_S, mode: 5.0, bus: 5.5 };
export const RET_SHORT = { roar: 8.25, core: 1.5, end: 12.65, mode: 2.0, bus: 2.5 };
/**
 * The Oath show (sealing-crystal/nidhogg-oath.js OATH_END / oathBeats(); the test cross-checks them): black = full black
 * (lids shut, T.dizzy[1]), drink = the Crystal drinks the souls (T.arrive1), end = the show's end (HUD back 29.6-31.0).
 * The music leaves the dragon phase for good: the loop fades out ending ON the black, silence under it, the Crystal music
 * (the crystalLoop landing of fall_later) lands ON the drink and stays for the rest of the battle (Ascension rounds).
 */
export const OATH = {
  blurFrom: 7.0, black: 10.4, eyes: 15.4, drink: 27.8, end: 31.6,   // show beats (blurFrom = OATH_T.blurFrom, eyes = oathBeats().eyes; the test cross-checks them)
  // v2 (user 2026-12-12 on the v5 recording): the music turns muddy + echoing while they lose consciousness (lowpass sweeps down
  // from the first orb hit, reverb opens), the music itself fades 7.4 -> 12.4 (past the black, the echo tail rings on), the bus
  // then takes the reverb tail out by 14.2 and the mix is reset (bus open) at 14.5.
  fadeFrom: 7.0 + 0.4, voicesGone: 12.4, busFromS: 12.4, busDurS: 1.8, resetAt: 14.5,
  muddyIn: { hz: 450, wet: 0.7 }, muddyDeep: { hz: 180, wet: 0.95, rampS: 2.0 },
  // v3 (user 2026-12-12: "resume the OST after the first heartbeat"; "Continue (or start) Loop B choir version when they get back to
  // sense, but start it out in echo-y/muddy as they gain consciousness and the OST return to normal"): at the eyes the CHOIR of loop B
  // returns MUDDY (the fade's end values) -- v4 (user: "keep the loop 2 choir in echo-y mode until the first heart beat"): it eases to the
  // echo-y mode over echoRampS and stays echo-y until the heartbeat; the echo clears in stage 1 of the band's return (no clear before);
  // at the heartbeat the band comes back (bass + orchestra landing on a bar line, then the drums one bar later): loop B's normal mix.
  choirInS: 1.8, echoRampS: 2.5,   // echo-y from the eyes: 'oath-choir-echo' ramp starts ON the eyes, held to the heartbeat
  heart: 29.6,                       // the Crystal's heartbeat (nidhogg-oath-show.js OATH_HEARTBEAT_AT; the test cross-checks it)
  band1: { rampS: 1.5 }, band2: { at: 29.6 + 1.5 + 1.8, rampS: 0.4 },   // band1 ends on the first bar line >= heart + 1.5; band2 on the first >= band2.at + 0.4 (1-2 bars later)
  holdMixS: 36.5,                    // the turn mix waits for the band's return (heart + <= 1.7 + 1.5 + 1.8 + 0.4 + 1.7 bar slack)
  // oath-v7: the GM schedules the transition at this show second (rule deferS), not on the show's first frame: the calm stretch
  // after the roar + fragment swap (2.9-3.4) and before the dash (4.4); the first music step is 7.0 (3.4 s for the record to reach the players)
  planAt: 3.6,
};
/**
 * The Ascension's defeat music (sealing-crystal/nidhogg-ascension.js ascBeats(); the test cross-checks the beats): the music DRAINS
 * away under the show and is silent by `white`, so the roar (white + 0.15) rings alone ("music drain + roar ONLY"). It starts on the
 * swing (0.6). The band thins first (drums, then bass, then orchestra: each on its own voice gains, stem by stem), the choir leaves
 * last, while the filter + reverb sweep down with the Oath's own muddy modes (oath-muddy-in, then oath-muddy-deep); the bus then takes
 * the reverb tail out and the music ENDS (stopVoices + end: nothing resumes, the battle end after it owns nothing more).
 */
export const ASC = {
  swing: 0.6, white: 11.2, roar: 11.35,                              // show beats (ascBeats(): swing = ASC_T.move[0], white = ASC_T.toWhite[1])
  drums: { at: 0.6, durS: 1.4 }, bass: { at: 2.4, durS: 2.2 }, orch: { at: 4.2, durS: 3.0 }, choir: { at: 7.0, durS: 3.2 },   // out at 2.0 / 4.6 / 7.2 / 10.2
  muddyDeepAt: 7.0,                                                  // oath-muddy-in 0.6 -> 7.0 (450 Hz, wet 0.7), oath-muddy-deep 7.0 -> 10.4 (180 Hz, wet 0.95)
  busFrom: 10.2, busDurS: 1.0,                                       // the bus takes the tail out: silent exactly on the white
};
const ascensionDrainSteps = () => [
  { op: 'mode', at: ASC.swing, name: 'oath-muddy-in', rampS: ASC.muddyDeepAt - ASC.swing },
  { op: 'fadeVoices', at: ASC.drums.at, durS: ASC.drums.durS, curve: 'power', stems: [0] },
  { op: 'fadeVoices', at: ASC.bass.at, durS: ASC.bass.durS, curve: 'power', stems: [1] },
  { op: 'fadeVoices', at: ASC.orch.at, durS: ASC.orch.durS, curve: 'power', stems: [3] },
  { op: 'mode', at: ASC.muddyDeepAt, name: 'oath-muddy-deep', rampS: 3.4 },
  { op: 'fadeVoices', at: ASC.choir.at, durS: ASC.choir.durS, curve: 'power', stems: [2] },
  { op: 'busFade', at: ASC.busFrom, durS: ASC.busDurS },
  { op: 'stopVoices', at: ASC.white + G128 },
  { op: 'end', at: ASC.white + G128 },
];
const returnBuildSteps = (R) => [
  { op: 'busFade', at: 0, durS: R.core }, { op: 'stopVoices', at: R.core + G128 },
  { op: 'mode', at: R.mode, name: 'dragon', rampS: 0.01 }, { op: 'bus', at: R.bus, value: 1 },
  { op: 'land', from: S(N.build), land: S(N.climax), at: R.roar, fadeInS: 0.5, fadeOutAt: R.roar - XF, fadeOutS: XF, stopAt: R.roar + G128, primary: false },
  { op: 'land', from: S(N.loopA[0]) - XF, land: S(N.loopA[0]), at: R.roar, region: 'A', fadeInS: XF },
];
const returnClimaxSteps = (R) => [
  { op: 'busFade', at: 0, durS: R.core }, { op: 'stopVoices', at: R.core + G128 },
  { op: 'mode', at: R.mode, name: 'dragon', rampS: 0.01 }, { op: 'bus', at: R.bus, value: 1 },
  { op: 'land', from: S(N.build), land: S(N.climax), at: R.roar, region: 'B', fadeInS: 0.5 },
];
const choirAloneOutSteps = (R) => [
  { op: 'mode', at: R.roar - CHOIR_ALONE.inS, name: 'crystal-choir-in', rampS: CHOIR_ALONE.inKneeS },
  { op: 'mode', at: R.roar - CHOIR_ALONE.inS + CHOIR_ALONE.inKneeS, name: 'dragon', rampS: CHOIR_ALONE.inS - CHOIR_ALONE.inKneeS },
];
/** The Oath's front (see oath_loopb_start): the muddy fade out to the choir alone, muddy. keep = the voices run on silent (a continue). */
const oathFrontSteps = (keep) => [
  { op: 'mode', at: OATH.blurFrom, name: 'oath-muddy-in', rampS: OATH.black - OATH.blurFrom },
  { op: 'fadeVoices', at: OATH.fadeFrom, durS: OATH.voicesGone - OATH.fadeFrom, curve: 'power', ...(keep ? { keep: true } : {}) },
  { op: 'mode', at: OATH.black, name: 'oath-muddy-deep', rampS: OATH.muddyDeep.rampS },
  { op: 'busFade', at: OATH.busFromS, durS: OATH.busDurS },
  ...(keep ? [] : [{ op: 'stopVoices', at: OATH.busFromS + OATH.busDurS + G128 }]),
  { op: 'bus', at: OATH.resetAt, value: 1 },
  { op: 'mode', at: OATH.resetAt, name: 'oath-choir-muddy', rampS: 0.01 },
];
/** The Oath's back (after the loop B choir is in): the choir eases from muddy to echo-y and stays so; the band (and the clean sound) returns after the heartbeat. */
const oathBackSteps = () => [
  { op: 'mode', at: OATH.eyes, name: 'oath-choir-echo', rampS: OATH.echoRampS },
  { op: 'mode', at: OATH.heart, name: 'oath-band-1', rampS: OATH.band1.rampS, endOnBar: true },
  { op: 'mode', at: OATH.band2.at, name: 'dragon', rampS: OATH.band2.rampS, endOnBar: true },
];
/** beatNear on the roar: true = the short return show (the short twin of each transition below). */
const SHORT_RETURN = { beatNear: { beat: 'roar', s: RET_SHORT.roar, tolS: 0.05 } };
/**
 * The first fall's two show variants (sealing-crystal/nidhogg-fall.js firstFallTrial), as the fall hook reports them in
 * ev.beats (fallBeats): the LONG stepped show (the default since 2026-12-08: end 30.488, crystal step 1 at 18.419, the
 * choir's first word at 17.891 = COMBO.firstLong.steps[0] - 0.528, void-birth.js) and the OLD show (the { style: "off" }
 * hatch: end 20.6, crystal = first word at 13.2). The director picks the transition by the reported end (beatNear), so a
 * re-timed show falls to the default and the log shows the beat it saw. adaptive-bgm/nidhogg-music-director.test.mjs
 * cross-checks these numbers against the sealing-crystal tables.
 */
export const FIRST_FALL_SHOWS = { long: { end: 30.488, word: SHOW.choirLong, transition: 'fall_first_long' }, off: { end: 20.6, word: SHOW.choir, transition: 'fall_first' } };
/**
 * First fall, approved baseline = listen/crystal.js scene 'fall-bedB' with BEDB.bed false (user 2026-12-07): silence in the
 * black, the FIRST WORD (wordStart) on the crystal (+13.2 s), the vocals-only breath (crystal-word-swell-vox2.flac, word at
 * file second 0.5) ending on it, the orchestra in from D + 0.8 s at -30 dB rising (linear in dB, 60 ms sine fade-in) to 0 dB
 * at the word, then drums 0.4 s / bass + vocals 0.07 s equal-power fade-ins from the word (spliceEntry spec), the choir
 * sings both phrases, hands over at sample 7419360 (crystal-inst, 0.45 s centred), then the baked percussion + bass loop.
 * One voice from otherFrom carries all four stems, so the 'other' lead-in and the word are one continuous source
 * (crystal.js splices identical samples there).
 */
const WORD_IN_B = [
  { stems: [3], atMusic: S(N.otherFrom), durS: S(N.word - N.otherFrom - 8), fromDb: -30, inS: 0.06 },
  { stems: [0], atMusic: S(N.word), durS: 0.4, curve: 'power' },
  { stems: [1, 2], atMusic: S(N.word), durS: 0.07, curve: 'power' },
];
const VOX_ALIGN = S(24000);   // analysis/crystal-word-swell-vox2.json wordOffsetSamples
/**
 * CONFIG: which return lands loop A on the roar when the crystal core is above half HP: 'return_build' = transitions page
 * 'tr-build' (build-up, 40 ms xfade into loop A), approved. (The 'tr-rise' alternative was removed from the score in step 4b;
 * listen/crystal.js keeps its own copy for the page.)
 */
export const RETURN_TO_LOOP_A = 'return_build';
export const RETURN_TO_LOOP_A_SHORT = 'return_build_short';
/** CONFIG: the battle-start transition (user, 2026-12-08: candidate A approved). start_rise stays in the score, unused. */
export const BATTLE_START = 'start_top';
/**
 * Army of the Damned as the loop B trigger (user 2026-12-08: loop A -> climax on the Army roar -> loop B). The user chose
 * army_cover_long (ARMY_TO_LOOP_B, step 3a: the director runs it on the first Army show while the music is in loop A).
 * t=0 = the Army show's start (its t0: rig roar starts, Darkness5); the roar = the jaw snap at roar = 1.10 s (rig-motions.js roar
 * peakAt; tools/handoffs/nidhogg-music-army-transition-survey.md section 2). The music turn starts BEFORE t0 (negative step
 * times): the game must fire its hook that much earlier and hold the show back.
 * buildS = the whole build-up (N.build -> N.climax); ARMY.lead = how long before show t0 the music turn starts (the show delay after the hook).
 */
const ARMY_ROAR = 1.10;
export const ARMY = {
  roar: ARMY_ROAR, buildS: S(N.climax - N.build), coverFadeS: 0.5,
  longEndS: 0.03,   // army_cover_long: loop A's slow fade ends this long before the roar (so the roar's first 10 ms carry the climax alone)
};
ARMY.lead = { army_cover_long: ARMY.buildS - ARMY_ROAR };
/**
 * CONFIG (user 2026-12-08, the page's row "a"): the transition that brings loop B in on the Army roar. The music turns
 * ARMY.lead[ARMY_TO_LOOP_B] = 1.923 s before the Army show starts, loop A fades (equal power) from the turn to silence at the
 * roar, the whole 3.023 s build-up plays, the climax downbeat lands on the roar (show t0 + 1.10 s), then loop B.
 */
export const ARMY_TO_LOOP_B = 'army_cover_long';

/**
 * Picture timings the battle start / end candidates are built on (seconds). NOT measured in game; computed from the code:
 * opening: t=0 = the crack-out's break = the music release (director-init.js:1843 playBattleBgm, fired just before the
 *   shatter release :1908; the playlist start reaches clients ~0.1-0.3 s later). Crack-out: crack-out-painter.js
 *   crackOutPlan (leak 0.15, black 3.77, eyes 4.75, dark 8.3 = CRACK_OUT_MS); the awakening show then runs from that black
 *   (nidhogg-awakening.js awakeningPlan, +8.3 s: claw 4.0, wing 7.6, black 11.2, smoke 11.8, roar (pierce) 13.4, roar over
 *   16.1, camera back 17.1, arrive 18.9, party faded in 19.77 = `arrived`); then director-init.js:1945-1995 HUD + stance
 *   + BATTLE START plate (round-plate.js: text in +0.18 s, closes from +1.35, gone +1.65; the start is estimated ~0.3 s
 *   after `arrived`).
 * death: t=0 = the killing blow on the crystal (the death show starts 0.03 s after the damage write, design doc §8):
 *   crystal-death.js DEATH: spin stops 0-2, flashes 2 / 4 / 5 / 7, cracks + screen flash 10, shatter 17.0, full white 19.8,
 *   black 26.3 (ENDING_BLACK_AT), then the GM's battle-end prompt and the victory playlist track (battle-end-fx.js:107).
 */
export const NIDHOGG_PICTURE = {
  opening: { eyes: 4.75, showStart: 8.3, claw: 12.3, wing: 15.9, black: 19.5, smoke: 20.1, roar: 21.7, roarEnd: 24.4, back: 25.4, arrive: 27.2, partyIn: 28.07, banner: 28.37, bannerText: 28.55, bannerGone: 30.02 },
  // crystal-death.js:21-31 DEATH + :37-39 ENDING (black ending: the crystal is the battle's last foe); t=0 = the blow
  // (the show's clock starts ~0.03 s after the damage write). spinStop 0-2; four crystal flashes 2/4/5/7 (each 0.75 s);
  // label "Silence" 7.75-10; crack = cracks + screen flash (0.5 s) + Crash SFX; jets 10.8/12.0/13.2; build-up (surge)
  // 13.5 with pours 14.1/15.0/15.7/16.3; white-out from 16.4; impact dip 16.82; SHATTER = the explosion 17.0 (hero frame,
  // Collapse4 + SE_EXPLODE3, the build-up rumble's peak); full white 19.8, held to 24.8, black 26.3 = ENDING_BLACK_AT.
  death: { flash1: 2.0, flash2: 4.0, flash3: 5.0, flash4: 7.0, flashesEnd: 7.75, crack: 10.0, jet1: 10.8, jet2: 12.0, jet3: 13.2, surge: 13.5, whiteFrom: 16.4,
    shatter: 17.0, white: 19.8, toBlack: 24.8, black: 26.3 },
  // Army of the Damned (tools/anim-studio/lib/nidhogg-shots/army-of-the-damned.inner.js, default cfg; t=0 = the show's t0): the roar
  // (jaw snap) at 1.10 s; the show ends at TOTAL = max(UNI + holdMs + fadeMs, PEAK + roarHold + 600 ms) with UNI = PEAK + tetherLag +
  // (n - 1) x stagger + extend + unisonLag: 1.10 + 0.08 + 0.20 + 0.65 + 0.55 + 0.45 = 3.03 s + 0.22 s per fragment after the first,
  // at least 1.10 + 1.5 + 0.6 = 3.2 s. n = the fragments it targets (the hook reports them; unknown = a party of 4).
  army: { roar: 1.10, endBaseS: 3.03, endPerFragmentS: 0.22, endMinS: 3.2, defaultFragments: 4 },
};
const DE = NIDHOGG_PICTURE.death;
const OPEN = NIDHOGG_PICTURE.opening;
const PA = NIDHOGG_PICTURE.army;
/** The Army show's end (s after its t0) as a director hold model (nidhogg-music-director.js holdMixSOf): base + per x (n - 1), >= min. */
const ARMY_SHOW_END = { baseS: PA.endBaseS, perS: PA.endPerFragmentS, minS: PA.endMinS, count: 'fragments', defaultCount: PA.defaultFragments };
/**
 * Where the victory music's ENDING could start (audition row on listen/battle-flow.html, 2026-12-08): the track played from
 * silence at `sample`, full mix (mode dragon), straight through to its own break-off, final hit and tail, no splice. A voice
 * starts ENDING_START_PRE_S before the point with a ENDING_START_FADE_S fade-in, so the point itself is the first full-level
 * sample. Latest (shortest run-up) first. holds = the choir is already singing a held chord when the point arrives.
 * Samples are the analysis grid (analysis/victory-choir.json bars / beats / vocal onsets); handoff
 * tools/handoffs/nidhogg-music-ending-starts.md has the per-point check.
 */
export const ENDING_START_PRE_S = 0.010;
export const ENDING_START_FADE_S = 0.010;
export const NIDHOGG_ENDING_STARTS = [
  { id: 1, sample: 11778661, name: 'the ending proper', first: 'The last bar line of loop B: the full band lands on it, the choir already holding a chord (D3).', holds: true },
  { id: 2, sample: 11690880, name: "the last phrase's first note", first: "The choir's last phrase starts out of its breath, on its first note.", holds: false },
  { id: 3, sample: 11684640, name: 'drum + bass hit in the breath', first: 'A drum and bass hit while the choir takes a breath; the last phrase follows 0.13 s later (entry A).', holds: false },
  { id: 4, sample: 11577120, name: 'low choir re-attack', first: 'The low choir re-attacks (drums and bass underneath) 2.2 s before the breath and the last phrase.', holds: false },
  { id: 5, sample: 11284128, name: 'pickup hit into the low choir (entry C)', first: 'A drum and orchestra pickup hit, the choir already holding; the low choir changes chord on the bar line 0.47 s later.', holds: true },
  { id: 6, sample: 11223319, name: 'the full-mix peak bar', first: 'The band on a bar line, among the loudest full-mix frames before the ending; the choir already singing.', holds: true },
  { id: 7, sample: 10917600, name: 'the phrase that climbs to the highest note', first: 'The choir sings on after a short breath and climbs to the highest sung note (A5) 3.4 s later.', holds: false },
  { id: 8, sample: 10750746, name: 'the climb to the loudest choir', first: 'A drum, bass and choir attack (the choir re-attacks on D#5) that climbs to the loudest choir note (G#5) 1.7 s later.', holds: false },
  { id: 9, sample: 10528800, name: "the choir's big entrance", first: 'The choir comes in from nothing after 2.7 s without choir, over the band.', holds: false },
];
/** The candidates per moment (A, B), for the listening page and the later game wiring. */
export const NIDHOGG_END_CANDIDATES = {
  battleStart: ['start_top', 'start_rise'],   // A approved 2026-12-08 = BATTLE_START; B kept, unused
  // 2026-12-08 (user): the blow stops the music, silence through the flashes, the choir from the track's end comes back
  // as the crystal starts to break, a choir high point on the explosion. Not judged yet.
  victory: ['victory_end_phrase', 'victory_top_note', 'victory_loud_choir'],
  // 2026-12-08 (user chose victory_end_phrase): its stop softened, and three entries with a build-up into the last phrase.
  victoryStop: ['victory_end_phrase', 'victory_end_phrase_soft'],
  victoryEntry: ['victory_entry_pickup', 'victory_entry_rise', 'victory_entry_long'],
  victoryFade: ['victory_fade_short', 'victory_fade_mid', 'victory_fade_long'],   // 2026-12-08: the music fades in after the crack
  victoryOnShatter: ['victory_on_shatter', 'victory_sfx_only'],   // 2026-12-08: the choir returns on the shatter; the same with no music
  victoryOld: ['victory_ending', 'victory_cut'],   // the earlier A / B (listening page ?old=1 only)
  defeat: ['defeat_drain', 'defeat_bed'],
};
/**
 * Victory "silence, then the choir": hard stop on the blow (30 ms), silence through the flashes, the full mix (dragon,
 * with the choir) fades in from the crack (DE.crack, 10.0 s) to the first beat after it, and the chosen choir high point
 * lands on the shatter (DE.shatter, 17.0 s); then on to the track's own break-off, final hit and tail. hp = the high
 * point, entry = the beat the fade-in reaches full level on, jump = an optional bar-aligned crossfade to the ending.
 */
const VSC = { stopS: 0.03, xfS: 0.08, tailS: 0.1 };
/**
 * The stop on the blow (2026-12-08). 'cut' = the 30 ms stop the user called "a bit harsh". 'soft' = the music is knocked
 * away: the reverb send opens on the playing mix (40 ms), the stems fall dB-linearly to -80 dB over 0.32 s into it, the
 * reverb tail is faded out from 0.9 to 1.5 s (silent by 1.5 s; the first flash is at 2.0 s), the voices stop, the mix
 * resets to dragon at 1.6 s and the bus re-opens at 4.2 s (after the 2.5 s impulse has run out behind the stopped voices).
 * silentAt = from here on the output is silent until the music comes back.
 */
const VSOFT = { wetS: 0.04, fadeS: 0.32, busAt: 0.9, busS: 0.6, resetAt: 1.6, busOnAt: 4.2 };
const VICTORY_STOP = {
  cut: { silentAt: VSC.stopS, steps: [
    { op: 'busFade', at: 0, durS: VSC.stopS },
    { op: 'stopVoices', at: VSC.stopS + G128 },
    { op: 'mode', at: 0.1, name: 'dragon', rampS: 0.01 },
    { op: 'bus', at: 0.12, value: 1 },
  ] },
  soft: { silentAt: VSOFT.busAt + VSOFT.busS, steps: [
    { op: 'mode', at: 0, name: 'victory-knock', rampS: VSOFT.wetS },
    { op: 'mode', at: VSOFT.wetS, name: 'victory-knock-out', rampS: VSOFT.fadeS },
    { op: 'busFade', at: VSOFT.busAt, durS: VSOFT.busS },
    { op: 'stopVoices', at: VSOFT.busAt + VSOFT.busS + G128 },
    { op: 'mode', at: VSOFT.resetAt, name: 'dragon', rampS: 0.01 },
    { op: 'bus', at: VSOFT.busOnAt, value: 1 },
  ] },
};
/** The death beats with the build-up lengthened by d seconds: the crack and the jets stay, the surge on moves d later. */
const deathLonger = (d) => ({ ...DE, surge: DE.surge + d, whiteFrom: DE.whiteFrom + d, shatter: DE.shatter + d, white: DE.white + d, toBlack: DE.toBlack + d, black: DE.black + d });
/**
 * One victory: stop (see VICTORY_STOP), silence, the voice from track sample inAt (default: the place heard at the crack),
 * full level on `entry` (power fade-in), the high point hp on pic.shatter; optional bar-aligned jump; then the track's own
 * break-off, final hit and tail. rise = staged entry: rise.stems climb from rise.fromDb (linear in dB) from the voice
 * start to `entry`, the other stems come in over rise.restS before `entry`. pic = the death beats this candidate needs.
 */
function silenceThenChoir({ hp, entry, inAt = null, rise = null, jumpFrom = null, jumpTo = null, stop = 'cut', pic = DE }) {
  if (hp == null) {   // no music after the stop (the 'sound effects only' scene): the stop, then the session ends at the black
    return { kind: 'show', steps: VICTORY_STOP[stop].steps.map(x => ({ ...x })).concat([{ op: 'end', at: pic.black }]) };
  }
  const from = inAt != null ? S(inAt) : S(hp) - (pic.shatter - pic.crack);   // track position where the voice starts
  const fadeInS = S(entry) - from;                                             // the fade-in ends on the entry
  const steps = VICTORY_STOP[stop].steps.map(x => ({ ...x }));
  const land = { op: 'land', from, land: S(hp), at: pic.shatter, region: null, fadeInS, curve: 'power' };
  if (rise) land.stemFades = [
    { stems: rise.stems, atMusic: from, durS: fadeInS, fromDb: rise.fromDb, inS: rise.inS },
    { stems: [0, 1, 2, 3].filter(i => !rise.stems.includes(i)), atMusic: S(entry) - rise.restS, durS: rise.restS, curve: 'power' },
  ];
  let endT;
  if (jumpFrom == null) {
    steps.push(land);
    endT = pic.shatter + S(N.total - hp);
  } else {
    const tj = pic.shatter + S(jumpFrom - hp), h = VSC.xfS / 2;   // the crossfade is centred on tj
    steps.push({ ...land, fadeOutAt: tj - h, fadeOutS: VSC.xfS, stopAt: tj + h + G128 });
    steps.push({ op: 'land', from: S(jumpTo) - h, land: S(jumpTo), at: tj, region: null, fadeInS: VSC.xfS, curve: 'power' });
    endT = tj + S(N.total - jumpTo);
  }
  steps.push({ op: 'end', at: endT + VSC.tailS });
  return { kind: 'show', steps };
}
/**
 * Where each victory candidate's landmarks fall (seconds after the blow), for the page, the check and later sync.
 * voiceIn = the voice starts, entry = full level (entryMusic = its track second), silentAt = silent from here until
 * voiceIn, pic = the death beats the candidate is timed to (NIDHOGG_PICTURE.death unless it needs a longer build-up).
 */
export function victoryTimeline(name) {
  const c = VICTORY_CHOIR[name]; if (!c) return null;
  const P = c.pic || DE, stop = c.stop || 'cut';
  if (c.hp == null) return { stop, silentAt: VICTORY_STOP[stop].silentAt, pic: P, voiceIn: null, entry: null, entryMusic: null, rise: false, highPoint: null, jump: null, endPhrase: null, endCrest: null, breakOff: null, finalHit: null, end: P.black, silent: true };
  const tj = c.jumpFrom == null ? null : P.shatter + S(c.jumpFrom - c.hp);
  const at = (x) => (tj == null || x < c.jumpFrom ? P.shatter + S(x - c.hp) : tj + S(x - c.jumpTo));
  const after = (x) => (tj == null ? P.shatter + S(x - c.hp) : tj + S(x - c.jumpTo));
  return { stop, silentAt: VICTORY_STOP[stop].silentAt, pic: P, voiceIn: c.inAt != null ? at(c.inAt) : P.crack, entry: at(c.entry), entryMusic: S(c.entry),
    rise: !!c.rise, highPoint: P.shatter, jump: tj, endPhrase: after(N.endPhrase), endCrest: after(N.endCrest),
    breakOff: after(N.endingBar), finalHit: after(N.finalHit), end: after(N.total) + VSC.tailS };
}
/** A victory whose straight track (crest on the shatter) fades in delayS after the crack over fadeS (sample-exact, equal power). */
const fadeAfterCrack = (delayS, fadeS, shiftSamples = 0) => {
  const hp = N.endCrest + shiftSamples;   // the track sample that sits on the shatter (later sample = the music comes earlier on the picture)
  const inAt = hp - Math.round((DE.shatter - DE.crack - delayS) * SRC_RATE);
  return { hp, inAt, entry: inAt + Math.round(fadeS * SRC_RATE), stop: 'soft' };
};
const VICTORY_CHOIR = {
  // 1. The ending's last choir phrase: its crest (B4) on the shatter; straight through, no jump. Final hit 19.55 s
  //    (just before full white), tail gone with the black.
  victory_end_phrase: { hp: N.endCrest, entry: N.endPhraseEntry },
  // 2. The highest note of the end (A5) on the shatter; on through the low choir, a bar-line jump 4 bars forward
  //    (235.555 -> 242.405 s), then the ending phrase intact. Final hit 29.83 s.
  victory_top_note: { hp: N.choirTop, entry: N.choirTopEntry, jumpFrom: N.choirTopJumpFrom, jumpTo: N.choirTopJumpTo },
  // 3. The loudest choir (G#5) on the shatter, the choir's big entrance 0.1 s before the first soul jet (10.71 s); in the breath
  //    after the G#5 a jump 10 bars forward into the low choir, then the ending phrase. Final hit 26.40 s (on the black).
  victory_loud_choir: { hp: N.choirLoud, entry: N.choirEntrance, jumpFrom: N.choirLoudJumpFrom, jumpTo: N.choirLoudJumpTo },
  // ---- 2026-12-08, the user chose 1; fixes for the stop ("a bit harsh") and the restart ("no build-up"). Not judged. ----
  // 1 with the soft stop; the entry unchanged (0.15 s fade at the crack into beat 241.122).
  victory_end_phrase_soft: { hp: N.endCrest, entry: N.endPhraseEntry, stop: 'soft' },
  // A. Silent through the crack; the music enters on the drum + bass pickup in the choir's breath (243.430 s, 12 ms
  //    fade) at 12.46 s, the last phrase starts 0.13 s later (12.59 s), crest on the shatter. No picture change needed.
  victory_entry_pickup: { hp: N.endCrest, entry: N.endPickup, inAt: N.endPickupIn, stop: 'soft' },
  // B. No picture change: from the crack the drums + bass rise from -30 dB (linear in dB, 60 ms sine start) to full on
  //    the same pickup (2.46 s); the orchestra and the choir join there (12 ms), as the choir's breath ends. The
  //    orchestra is not part of the rise: in 241-243.4 s it shares the most with the low choir (bleed / doubling, see handoff).
  victory_entry_rise: { hp: N.endCrest, entry: N.endPickup, rise: { stems: [0, 1], fromDb: -30, inS: 0.06, restS: S(N.endPickup - N.endPickupIn) }, stop: 'soft' },
  // C. A 12.9 s run-up: at the crack (10.0) the full mix enters on the pickup hit into the low-choir group (235.086 s,
  //    12 ms fade); 4 bars of low choir, the last phrase, the crest. Needs the build-up 5.886 s longer (shatter 22.886).
  // ---- 2026-12-08 (user): the soft stop, NO music through the crystal's own death sounds (flashes, crack, jets, build-up),
  //    then the full mix with the choir on the SHATTER (17.0 s) from the ending proper (track 245.389 s, sample 11778661, 10 ms
  //    attack), straight through: crest (247.972 s) at 19.58 s, break-off 21.87 s, final hit 22.13 s, session over ~29.6 s.
  //    Not judged by ear; VICTORY is unchanged.
  // ---- 2026-12-08 (user: "music fading in quickly a bit after the crack might work"): the same straight track as
  //    victory_end_phrase (crest on the shatter, break-off, final hit 19.55 s, tail), the soft stop, but the full mix fades in
  //    (equal power) from crack + delay over fadeS, so the crack's Crash is heard alone first. Not judged by ear.
  victory_fade_short: fadeAfterCrack(0.3, 0.6),   // starts 10.3 s, full 10.9 s
  // 2026-12-08 (user: the shatter comes a bit too fast; the choir should finish building up just before it): the same, with the music
  // 0.448 s earlier on the picture. Measured (50 ms RMS of vocals.flac): the build-up tops out at 248.300 s = crest 247.972 + 0.328 s (-15.9 dBFS);
  // the shatter now falls 0.12 s after it. Fade-in 10.3 -> 10.9 s unchanged (the voice enters 0.448 s further along the track), final hit 19.102 s.
  victory_fade_buildup: fadeAfterCrack(0.3, 0.6, 21500),
  // 2026-12-08 (user, after listening: the shatter is still half a second early; it should come right after the choir's last syllable): measured
  // (50 ms RMS of vocals.flac) the last syllable holds at about -18 dBFS to 248.55 s and is 10 dB down at 248.70 s (nothing sung after it, only the tail
  // dying away: -34 dBFS at 248.90 s). The shatter sits 0.06 s after that (248.759 s): 0.34 s later in the track than victory_fade_buildup, 0.788 s
  // later than the original. Fade-in 10.3 -> 10.9 s unchanged; final hit 18.757 s after the blow.
  victory_fade_syllable: fadeAfterCrack(0.3, 0.6, 54000),   // 54000 (user, 2026-12-08: "hear the choir to its end"): the shatter at track 249.096 s, the syllable's tail about 40 dB down (was 37800 = 248.759 s, the 10 dB-down point)
  victory_fade_mid: fadeAfterCrack(0.5, 1.0),     // starts 10.5 s, full 11.5 s
  victory_fade_long: fadeAfterCrack(0.8, 1.6),    // starts 10.8 s (the first soul jet), full 12.4 s (last phrase starts 12.59 s)
  victory_on_shatter: { hp: N.endProper, entry: N.endProper, inAt: N.endProper - 480, stop: 'soft' },
  // The same blow and stop with no music afterwards (the page's "sound effects only" scene; the session ends at the black).
  victory_sfx_only: { hp: null, stop: 'soft' },
  victory_entry_long: { hp: N.endCrest, entry: N.lowChoirPickup, inAt: N.lowChoirPickupIn, stop: 'soft', pic: deathLonger(S(N.endCrest - N.lowChoirPickup) - (DE.shatter - DE.crack)) },
};
/** CONFIG: the victory the battle uses. 2026-12-08: DECIDED by the user: soft stop on the killing blow, silence, the full mix fades in
 *  from 10.3 to 10.9 s after the blow (0.3 s after the crack), crest on the shatter (17.0 s), final hit 19.55 s. */
export const VICTORY = 'victory_fade_syllable';
/**
 * CONFIG (BGM step 3b, 2026-12-08): every battle end that is NOT the victory (the party flees, the GM ends the battle, a
 * defeat for now) fades the adaptive track out over this many seconds before the playlist stops it (transition
 * battle_end_fade, run by music-state.js endAdaptiveTrack from director-vfx.js stopBattleBgm). After the victory the
 * victory owns the ending: nothing is faded or cut.
 */
export const BATTLE_END_FADE_S = 2.0;
const VCUT = { hit: 0.1 };                              // victory B: the final hit 0.1 s after the blow
const DBED = { drop: 0.6, hold: 9.0, fade: 4.0 };       // defeat B: drop, hold under the defeat screen, fade

/**
 * First fall (fall-bedB, bed off): music gone by SHOW.gone, the first word on `choir` s with the breath, choir, handover, loop.
 * holdMixS = the fall show's end (step 4b): no turn mix while the show plays (the stale turn status would dip the choir).
 */
function fallFirst(choir, endS) {
  return { kind: 'show', holdMixS: endS, steps: [
    { op: 'busFade', at: 0, durS: SHOW.gone },
    { op: 'stopVoices', at: SHOW.gone + G128 },
    { op: 'mode', at: (SHOW.gone + choir) / 2, name: 'dragon', rampS: 0.01 },   // crystal.js runFall mixAt (mid-silence)
    { op: 'bus', at: (SHOW.gone + choir) / 2, value: 1 },
    { op: 'oneShot', extra: 'swellVox', at: choir, alignS: VOX_ALIGN },
    { op: 'land', from: S(N.otherFrom), land: S(N.word), at: choir, then: 'crystal', stemFades: WORD_IN_B, handover: HANDOVER },
  ] };
}

export const NIDHOGG_SCORE = {
  id: 'nidhogg',
  durationS: S(N.total),
  stems: [
    { name: 'drums', file: 'drums.flac' },
    { name: 'bass', file: 'bass.flac' },
    { name: 'vocals', file: 'vocals.flac' },   // choir
    { name: 'other', file: 'other.flac' },     // orchestra
  ],
  /** Where a Playlist start enters (playlist-adaptive.js): the opening section in the default dragon-phase mix. */
  opening: { section: 'intro', mode: 'dragon' },
  /**
   * Load gate (playlist-adaptive.js preloadAdaptiveScore): EVERY file this score can use, with its expected duration in
   * seconds (ffprobe of the real files, 2026-12-07). Paths are relative to the baseUrl folder that holds the stems.
   * A file counts as loaded only when fetched, decoded and its decoded duration is within tolS of durationS.
   * role 'stem' = one of score.stems (by name); 'extra' = decoded and kept for later steps (show swells), not used yet.
   * The baked crystal loop (score.loops.crystal) is rendered from the stems during the same prepare.
   */
  manifest: [
    { path: 'drums.flac', durationS: S(N.total), role: 'stem', stem: 'drums' },     // 15,674,167 B
    { path: 'bass.flac', durationS: S(N.total), role: 'stem', stem: 'bass' },       //  8,684,176 B
    { path: 'vocals.flac', durationS: S(N.total), role: 'stem', stem: 'vocals' },   // 17,106,749 B
    { path: 'other.flac', durationS: S(N.total), role: 'stem', stem: 'other' },     // 24,630,683 B
    { path: '../../listen/derived/crystal-word-swell.flac', durationS: S(60000), role: 'extra', id: 'swell' },        // 135,160 B
    { path: '../../listen/derived/crystal-word-swell-vox2.flac', durationS: S(27360), role: 'extra', id: 'swellVox' }, // 66,304 B
  ],
  vocalsFx: { stem: 2, hpQDb: -3.0103, peakHz: 3500, peakQ: 1.2 },   // per-mode vocalsHpHz / vocalsPeakDb (crystal-choir only); absent = bypass
  peak: { stem: 3, hz: 2800, q: 0.9 },         // listen/app.js VIO (violin softener)
  modes: NIDHOGG_MODES,
  loops: {
    A: { start: S(N.loopA[0]), end: S(N.loopA[1]) },
    B: { start: S(N.loopB[0]), end: S(N.loopB[1]) },
    // Crystal Round percussion + bass loop: 6.862 s, 1.5 s equal-power crossfade centred on the seam (lead 0.75 s). Baked by the engine.
    crystal: { start: S(N.crystalLoop[0]), end: S(N.crystalLoop[1]), xfS: 1.5, leadS: 0.75, curve: 'power' },
  },
  bars: Sa(BAR_SAMPLES),
  beats: Sa(BEAT_SAMPLES),
  ranges: [   // for position().section
    ['intro', 0, S(N.loopA[0])], ['loopA', S(N.loopA[0]), S(N.loopA[1])], ['bridge', S(N.loopA[1]), S(N.breakdown)],
    ['breakdown', S(N.breakdown), S(N.word)], ['crystalChoir', S(N.word), S(N.crystalLoop[0])], ['crystalLoop', S(N.crystalLoop[0]), S(N.crystalLoop[1])],
    ['breakdown', S(N.crystalLoop[1]), S(N.build)], ['build', S(N.build), S(N.climax)], ['climax', S(N.climax), S(N.loopB[0])],
    ['loopB', S(N.loopB[0]), S(N.loopB[1])], ['ending', S(N.loopB[1]), S(N.total)],
  ],
  landmarks: [
    ['loopAStart', S(N.loopA[0])], ['breakdownStart', S(N.breakdown)], ['choirWord', S(N.word)], ['choirStart', S(N.choirStart)],
    ['choirLeaves', S(N.hand)], ['buildStart', S(N.build)], ['climaxDownbeat', S(N.climax)], ['loopBStart', S(N.loopB[0])], ['endingStart', S(N.loopB[1])],
    ['introHit', S(N.introHit)], ['introSwellHit', S(N.introSwellHit)], ['introEntrance', S(N.introEntrance)], ['introLeadIn', S(N.introLeadIn)], ['finalHit', S(N.finalHit)],
  ],
  /** start({section}). region = native loop; then = splice into a baked crossfade loop. */
  sections: {
    intro:       { offset: 0, region: 'A' },                                      // intro once, then loop A
    loopA:       { offset: S(N.loopA[0]), region: 'A' },
    bridge:      { offset: S(N.loopA[1]), region: 'B' },                          // breakdown + build run on into loop B
    build:       { offset: S(N.build), region: 'B' },                             // build-up, climax downbeat, loop B
    climax:      { offset: S(N.climax), region: 'B' },                            // climax downbeat, then loop B (return_climax lands here)
    loopB:       { offset: S(N.loopB[0]), region: 'B' },
    ending:      { offset: S(N.loopB[1]), region: null },
    crystal:     { offset: S(N.word), then: 'crystal', stemFades: WORD_IN, handover: HANDOVER },   // choir once, then percussion + bass loop
    crystalLoop: { offset: S(N.crystalLoop[0]), then: 'crystal', fadeInS: 0.3 },                   // straight into the percussion + bass loop
  },
  /**
   * Section changes (music-state.js setSection, BGM step 2a). family of each section; moves = first match wins:
   * [from families, to sections, score transition]. A pair with no move crossfades on the next bar line ('bar').
   */
  families: { intro: 'A', loopA: 'A', bridge: 'B', build: 'B', climax: 'B', loopB: 'B', ending: 'E', crystal: 'C', crystalLoop: 'C' },
  moves: [
    [['A'], ['loopB', 'bridge'], 'A_to_B'],             // natural run-on through the bridge into loop B
    [['A', 'B'], ['crystal'], 'fall_first'],            // first fall: choir once, then the percussion + bass loop
    [['A', 'B'], ['crystalLoop'], 'fall_later'],        // later falls: straight into the loop as the crystal appears
    [['C'], ['intro', 'loopA'], 'return_build'],        // crystal > 50 %: build-up into loop A on the roar
    [['C'], ['build', 'climax', 'loopB', 'bridge'], 'return_climax'],   // (not reached by the director since step 3a: it passes its transitions explicitly)
    [['B'], ['ending'], 'victory'],
  ],
  /**
   * Turn-driven mix (listen/app.js "Play it like a battle" emulator, user-approved; Crystal Round = listen/crystal.js
   * "Play the Crystal Round like a battle", choir-once variant). up = foreground mix (UP_S), down = quieter (DOWN_S).
   */
  turnMix: {
    upS: NIDHOGG_FADES.upS, downS: NIDHOGG_FADES.downS,
    main: {
      partyPicking: ['menu', 'down'],                    // emuTurn kind 'p': menu, DOWN_S
      partyActing: ['low', 'up'],                        // emuAct: low, UP_S
      enemyPicking: ['menu-high', 'down'],               // emuTurn kind 'n'/'f' (about to act): menu-high, DOWN_S
      enemyActing: [['dragon', 'calm-choir'], 'up'],     // alternates per enemy action (nCount++ % 2), UP_S
      none: ['dragon', 'up'],                            // no turn status: the opening (dragon-phase) mix
    },
    crystal: {
      sections: ['crystal', 'crystalLoop'],
      picking: ['crystal-menu', 'down'],                 // toChoose: crystal-menu, DOWN_S (any side)
      acting: ['full', 'up'],                            // toAct: full, UP_S2 = 0.3 (any side)
      none: ['full', 'up'],
      choirOutAt: S(N.hand),                             // from here on a mix maps to its choir-out twin
      choirOut: CHOIR_OUT,
    },
  },
  /** Jump sets (fight-graph.json jumps, cue-sheet jumpPoints.AtoBridge). Kept for routes / a later variation port. */
  jumpSets: {
    AtoBridge: J([{from:2809926,to:9104293},{from:3324411,to:9104295},{from:3737482,to:6638588},{from:4496095,to:9104288},{from:4580816,to:9104282},{from:5279509,to:9104294},{from:5628215,to:9104285},{from:6470805,to:6638576},{from:6492118,to:9104290},{from:6596719,to:6596719,natural:true}]),
    B_internal: J([{from:9239532,to:9989785},{from:9928596,to:10318848},{from:10112085,to:10442290,flag:true},{from:10443160,to:10112928,flag:true},{from:11060827,to:11511992},{from:11469792,to:10318861},{from:11635786,to:11306633}]),
  },
  /**
   * Game-event rules (BGM step 2b, nidhogg-music-director.js, GM side). Keys = "<show>:<kind>" from the show-start hook
   * ("fu.bossShowStart" {show, kind, startedAt, ...}). A rule: { section, transition } (setSection with the show's start as
   * t=0), or { when: <condition>, then: rule, else: rule }.
   * Battle start (opening, then loop A) needs no rule yet. Battle end: director-vfx.js stopBattleBgm -> music-state.js
   * endAdaptiveTrack (battle_end_fade, or nothing after the victory).
   */
  director: {
    // Step 3c: the battle start. The opening show (sealing-crystal/nidhogg-awakening-show.js fires "fu.bossShowStart"
    // { show: 'nidhogg-opening', kind: 'start', startedAt = the crack-out's start, beats: { roar } }) is the clock:
    // `transition` (BATTLE_START, user-approved "Battle start A") plays the track from its first note so the swell hit lands on
    // the roar (its land step's `at`). The director (nidhogg-music-director.js openingStart) joins it at the position it
    // would have had when the track starts late; a roar already past = nothing (the track plays from the top, as before).
    // Step 4b: the crack-out's real length varies by client (its painter warm-up), so the awakening show fires a second hook
    // (kind 'reanchor') when it really starts; the director then moves the timeline by the error when it is >= reanchor.tolMs,
    // with an equal-power crossfade of reanchor.xfadeS into the same track 'error' seconds earlier / later (it lands in the
    // intro's sustained stretch, track ~4.2-6.5 s: drums decayed below -55 dB, pads and choir held).
    opening: { show: 'nidhogg-opening', kind: 'start', section: 'intro', transition: BATTLE_START, reanchor: { tolMs: 30, xfadeS: 0.25 } },
    // Step 3b: the victory. A defeat style with stopsBgm (the Sealing Crystal) does NOT cut an adaptive track: the defeat
    // reactor arms it (nidhogg-music-director.js armVictory) and the director runs `transition` (setSection into `section`)
    // with t=0 = the death show's own start (the "fu.bossShowStart" hook of show `show`, crystal-death-show.js), or the
    // blow when this GM draws no death show. From whatever plays at the blow (the soft stop takes the playing mix).
    victory: { show: 'crystal-death', section: 'ending', transition: VICTORY },
    // Step 3a (user, 2026-12-08): loop B starts on the ARMY OF THE DAMNED roar, not on a return. Conditions read the section
    // the music is in now ({ sectionFamilyIs }: the replicated record's section -> families above; a `keep` leaves it, so
    // once the Army has brought loop B in, every later fall / return reads family B and keeps it). { keep: true } = no
    // section change at all. leadS = the music turn starts that long before the show's t=0: the show is held back for it
    // (a pre-rolled hook, nidhogg-music-director.js planBossShow); no leadS = no hold.
    shows: {
      // round 1: the variant the GM plays (FIRST_FALL_SHOWS): the long stepped show (default; first word +17.891 s, choir
      // leaves on the Crystal Round 30.488) or the old { style: "off" } show (20.6 s; first word = crystal +13.2 s)
      'nidhogg-fall:first': {
        when: { beatNear: { beat: 'end', s: FIRST_FALL_SHOWS.off.end, tolS: 0.05 } },
        then: { section: 'crystal', transition: FIRST_FALL_SHOWS.off.transition },
        else: { section: 'crystal', transition: FIRST_FALL_SHOWS.long.transition },
      },
      'nidhogg-fall:repeat': {                                                         // show 5.8 s; crystal pops in +4.3 s = percussion + bass
        when: { sectionFamilyIs: 'B' },
        then: { when: { mixIs: 'choir_alone_in' }, then: { keep: true },                // (a second fall hook while the choir alone is on: nothing)
                else: { mix: 'choir_alone_in' } },                                      // loop B reached (Army): it keeps playing, the mix goes to the choir alone (step 3d)
        else: { section: 'crystalLoop', transition: 'fall_later' },                     // before the Army: percussion + bass loop
      },
      'nidhogg-return:return': {                                                       // show 15.75 s; roar +11.35 s
        when: { mixIs: 'choir_alone_in' },
        then: { when: SHORT_RETURN, then: { mix: 'choir_alone_out_short' }, else: { mix: 'choir_alone_out' } },   // a choir-alone Crystal Round is on: the full music is back on the roar (step 3d); short return = the short twin
        else: {
          when: { sectionFamilyIs: 'B' },
          then: { keep: true },                                                         // loop B reached: it keeps playing, no landing, no mix change
          else: { when: SHORT_RETURN,                                                   // every return before the Army: loop A lands on the roar (short return: on 8.25 s)
                  then: { section: 'loopA', transition: RETURN_TO_LOOP_A_SHORT },
                  else: { section: 'loopA', transition: RETURN_TO_LOOP_A } },
        },
      },
      // The Oath (nidhogg-oath-show.js, the dragon phase, loop A or loop B, any turn mix): "Move to Crystal music" (user
      // 2026-12-12), v3: the OST fades muddy into the black, then LOOP B's choir comes back muddy on the eyes and the band after the
      // heartbeat. Already in the Crystal family (crystal round: a repeat hook): keep. Music in loop B (family B): continue it
      // (oath_loopb_continue, a mix-only show, section stays). Anything else (loop A, intro): loop B starts (oath_loopb_start; the
      // record's section becomes loopB, so the returns / falls of the Ascension rounds read family B). deferS (oath-v7): run at show 3.6 s.
      'nidhogg-oath:oath': {
        when: { sectionFamilyIs: 'C' },
        then: { keep: true },
        else: {
          when: { sectionFamilyIs: 'B' },
          then: { mix: 'oath_loopb_continue', deferS: OATH.planAt },
          else: { section: 'loopB', transition: 'oath_loopb_start', deferS: OATH.planAt },
        },
      },
      // The Dragon King's Ascension (nidhogg-ascension-show.js, "fu.bossShowStart" kind "ascension", beats ascBeats()): the defeat. Whatever
      // plays (loop B after the Oath; the crystal loop or loop A are handled the same: every voice drains stem by stem) drains away
      // on the show's clock and ends on the white. No section change, no deferral (the first step is 0.6 s after the hook).
      'nidhogg-ascension:ascension': { mix: 'ascension_drain' },
      // Army of the Damned (soul-tithe.js, the first round of each dragon phase from the second return on). Music still in
      // loop A (the first Army of the fight): ARMY_TO_LOOP_B, the show held by its lead. Already in loop B (a repeat Army
      // show) or anything else: keep, no hold. The same event with played: false (the show was due but did not play) runs
      // the same transition with no show (the climax 3.023 s after the turn).
      'nidhogg-army:army': {
        when: { sectionFamilyIs: 'A' },
        // holdMixS (step 4b): the turn mix resumes when the Army show ends (its length grows with the fragments it targets), not
        // 0.1 s after the climax downbeat. A hook that reports the show's own end (ev.showEndS) wins over the model.
        then: { section: 'climax', transition: ARMY_TO_LOOP_B, leadS: ARMY.lead[ARMY_TO_LOOP_B], holdMixS: ARMY_SHOW_END },
        else: { keep: true },
      },
    },
  },
  /** runTransition(name, {at: show t=0 context time}). Show seconds from listen/crystal.js. */
  transitions: {
    A_to_B: { kind: 'route', target: 'B', route: 'natural', jumpSet: 'AtoBridge', xfadeMs: 20, maxWaitS: 20, fallback: 'bar', fromRange: { start: S(N.loopA[0]), end: S(N.loopA[1]) } },   // fight.js DEFAULT_ROUTES.A_to_B
    // First fall (crystal.js 'fall-bedB', bed off): t=0 = the fall show's start (= kill blow). Music gone by 7.0 s, the FIRST WORD
    // lands on the crystal at 13.2 s with the breath, choir both phrases, handover, percussion + bass loop.
    // fall_first = the OLD first-fall show (the { style: "off" } hatch, word +13.2 s). fall_first_long = the REAL first fall
    // since 2026-12-08 (the long stepped show, 30.488 s): the same steps with the word on +17.891 s (breath from 17.391, mode +
    // bus at 12.4455), so the choir leaves (handover, music time) at 17.891 + 12.597 = 30.488 = the Crystal Round.
    fall_first: fallFirst(SHOW.choir, FIRST_FALL_SHOWS.off.end),
    fall_first_long: fallFirst(SHOW.choirLong, FIRST_FALL_SHOWS.long.end),
    // The step-1a first fall (crystal.js 'fall-word' baseline: choirStart on +13.2 s, no breath). Kept for A/B; not used by the director.
    fall_first_choirstart: { kind: 'show', steps: [
      { op: 'busFade', at: 0, durS: SHOW.gone },
      { op: 'stopVoices', at: SHOW.gone + G128 },
      { op: 'mode', at: (SHOW.gone + SHOW.choir - S(N.choirStart - N.word)) / 2, name: 'dragon', rampS: 0.01 },
      { op: 'bus', at: SHOW.choir - S(N.choirStart - N.word), value: 1 },
      { op: 'land', from: S(N.word), land: S(N.choirStart), at: SHOW.choir, then: 'crystal', stemFades: WORD_IN, handover: HANDOVER },
    ] },
    // Step 3d: the choir-alone Crystal Round (mix-only shows: no landing, the section / anchor of the record stay; music-state.js
    // setMix). t=0 = the fall show's start. choir_alone_in: the knee ends the choir alone ON the crystal's pop (+4.3 s); holdTurnMix =
    // the players' turns change nothing for the whole Crystal Round (the page runs no turn mix there). choir_alone_out: t=0 = the
    // return show's start; the full music is back ON the roar (+11.35 s); holdMixS = the normal turn mix resumes when the show ends.
    // preMode = the mix a late joiner gets before the first step.
    choir_alone_in: { kind: 'show', mixOnly: true, holdTurnMix: true, steps: [
      { op: 'mode', at: LATER.crystal - CHOIR_ALONE.outS, name: 'crystal-choir-out', rampS: CHOIR_ALONE.outKneeS },
      { op: 'mode', at: LATER.crystal - CHOIR_ALONE.outS + CHOIR_ALONE.outKneeS, name: 'crystal-choir', rampS: CHOIR_ALONE.outS - CHOIR_ALONE.outKneeS },
    ] },
    choir_alone_out: { kind: 'show', mixOnly: true, preMode: 'crystal-choir', holdMixS: CHOIR_ALONE.retS, steps: choirAloneOutSteps(RET_FULL) },
    choir_alone_out_short: { kind: 'show', mixOnly: true, preMode: 'crystal-choir', holdMixS: RET_SHORT.end, steps: choirAloneOutSteps(RET_SHORT) },
    // Later fall (crystal.js runTrFall): t=0 = show start. Percussion + bass loop starts as the crystal appears (+4.3 s).
    fall_later: { kind: 'show', steps: [
      { op: 'busFade', at: LATER.fadeFrom, durS: LATER.fadeS },
      { op: 'stopVoices', at: LATER.fadeFrom + LATER.fadeS + G128 },
      { op: 'bus', at: LATER.mid, value: 1 },
      { op: 'mode', at: LATER.mid, name: 'crystal-inst', rampS: 0.01 },
      { op: 'land', from: S(N.crystalLoop[0]), land: S(N.crystalLoop[0]), at: LATER.crystal, then: 'crystal', fadeInS: 0.3 },
      { op: 'mode', at: LATER.round, name: 'crystal-inst-menu', rampS: 0.6 },
    ] },
    // The Oath v3 (t=0 = the show's start). The playing music (loop A or B) turns muddy + echoing from the first orb hit (7.0: lowpass
    // down, reverb up, ramp to the black 10.4, then deeper to 12.4) while it fades 7.4 -> 12.4 on its voice gains (fadeVoices; the bus
    // stays open so the reverb tail rings on past the black); the bus then takes the tail out (12.4 -> 14.2) and is open again at 14.5
    // with the mix = the choir alone, still muddy (180 Hz, wet 0.95). On the eyes (15.4) loop B's CHOIR fades in muddy and clears 15.8 ->
    // 19.0 (the show's blur-clearing 15.8-17.7 + a little); at the heartbeat (29.6) the band returns: bass + orchestra (ending on a
    // bar line), the drums one bar later = 'dragon', loop B's normal mix; the turn mix follows after holdMixS. Two variants:
    //  - oath_loopb_start: loop A (or anything not loop B): the old voices stop, loop B STARTS at its natural entry 189.67 on the eyes.
    //  - oath_loopb_continue: music already in loop B: a mix-only show (the record's section / anchor stay), the loop B voice keeps
    //    running silent under the black and its choir fades back in at its running position ("as if it had kept playing").
    oath_loopb_start: { kind: 'show', holdMixS: OATH.holdMixS, steps: [
      ...oathFrontSteps(false),
      { op: 'land', from: S(N.loopB[0]), land: S(N.loopB[0]), at: OATH.eyes, region: 'B', fadeInS: OATH.choirInS },
      ...oathBackSteps(),
    ] },
    oath_loopb_continue: { kind: 'show', mixOnly: true, holdMixS: OATH.holdMixS, steps: [
      ...oathFrontSteps(true),
      { op: 'reviveVoices', at: OATH.eyes, durS: OATH.choirInS, curve: 'power' },
      ...oathBackSteps(),
    ] },
    // Return, crystal > 50 % (crystal.js runTrLoopA 'build'): build-up, 40 ms equal-power xfade ENDING on the roar into loop A.
    // holdMixS (step 4b): the turn mix resumes when the return show ends (15.75 s), as after choir_alone_out, not 0.55 s after the roar.
    return_build: { kind: 'show', holdMixS: RETURN_SHOW_S, steps: returnBuildSteps(RET_FULL) },
    // Repeat returns: the same steps for the short show (roar 8.25 s, end 12.65 s); chosen by beatNear(roar) on the hook's beats.
    return_build_short: { kind: 'show', holdMixS: RET_SHORT.end, steps: returnBuildSteps(RET_SHORT) },
    // Return, crystal <= 50 % (runTrReturn 'climax'): the climax downbeat lands on the roar, runs on into loop B.
    // NOT selected by the director since step 3a (2026-12-08: loop B starts on the Army roar); kept for the pages / engine check T2.
    return_climax: { kind: 'show', holdMixS: RETURN_SHOW_S, steps: returnClimaxSteps(RET_FULL) },
    return_climax_short: { kind: 'show', holdMixS: RET_SHORT.end, steps: returnClimaxSteps(RET_SHORT) },   // pages only, like return_climax
    // ---- Army of the Damned (see ARMY). t=0 = the Army show's start, roar at 1.10 s. ----
    // army_cover_long (user 2026-12-08, row "a", approved): the whole build-up (3.023 s) plays; loop A fades out (equal power:
    // it stays present most of the way and drops in the last second) from the music turn to silence at the roar (it ends
    // ARMY.longEndS before it); the climax downbeat lands on the roar and runs on into loop B.
    army_cover_long: { kind: 'show', steps: [
      { op: 'fadeVoices', at: ARMY_ROAR - ARMY.buildS, durS: ARMY.buildS - ARMY.longEndS, curve: 'power' },
      { op: 'mode', at: ARMY_ROAR - ARMY.buildS, name: 'dragon', rampS: ARMY.coverFadeS },
      { op: 'land', from: S(N.build), land: S(N.climax), at: ARMY_ROAR, region: 'B', fadeInS: 0.1 },
    ] },
    // The Ascension's defeat music (see ASC; t=0 = the show's start, hook "nidhogg-ascension:ascension"): a mix-only show (any section,
    // any turn mix: it works on the voices' own stem gains, no landing) that ENDS the music on the white (11.2): holdTurnMix + an `end`
    // step = the turn mix is frozen, the battle end that follows waits for it ("ending-owns", as after the victory) and adds no
    // battle_end_fade, a late joiner replays it and hears silence.
    ascension_drain: { kind: 'show', mixOnly: true, holdTurnMix: true, steps: ascensionDrainSteps() },
    victory: { kind: 'victory', maxWaitS: 8, xfadeMs: 300, leadBars: 2 },   // fight.js victoryOpts
    defeat: { kind: 'defeat', fadeS: 3 },                                    // fight.js defeatOpts

    // ---- Battle start / victory / defeat candidates (2026-12-08, not judged, not wired to game events) ----
    // Battle start A: from the track's very top, held 4.30 s so the swell's hit (17.403 s) lands on the roar (opening
    // +21.7 s); the first hit (0.252 s) then falls 0.2 s before the eyes (+4.75 s). t=0 = the crack-out's break.
    // holdMixS (step 4b): no turn mix until the opening has arrived (the party faded in, 28.07 s): a turn status left over from an
    // earlier battle must not dip the music right after the roar.
    start_top: { kind: 'show', fromSilence: true, holdMixS: OPEN.partyIn, steps: [
      { op: 'mode', at: 0, name: 'dragon', rampS: 0.01 },
      { op: 'land', from: 0, land: S(N.introSwellHit), at: OPEN.roar, region: 'A' },
    ] },
    // Battle start B: silent through the crack-out and the close-ups; the strings' return (25.98 s, entered 0.5 s early
    // under a 0.5 s fade) rises 3.2 s into the bass + orchestra entrance (29.148 s) on the roar, then runs on into loop A.
    start_rise: { kind: 'show', fromSilence: true, holdMixS: OPEN.partyIn, steps: [
      { op: 'mode', at: 0, name: 'dragon', rampS: 0.01 },
      { op: 'land', from: S(N.introStrings - 24000), land: S(N.introEntrance), at: OPEN.roar, region: 'A', fadeInS: 0.5 },
    ] },
    // Victory A: on the next bar line, a 0.25 s crossfade into the last bar (249.26 s) in the full mix: the music breaks
    // off and the final hit (250.517 s) comes 1.26 s after the bar line, then the track's own tail (silent by ~256 s).
    victory_ending: { kind: 'ending', to: S(N.endingBar), hit: S(N.finalHit), quantize: 'bar', xfadeS: 0.25, mode: 'dragon', tailS: 0.5 },
    // Victory B: the music is cut at once (50 ms) and the final hit sounds 0.1 s after the blow, full mix + reverb tail.
    victory_cut: { kind: 'show', steps: [
      { op: 'busFade', at: 0, durS: 0.05 },
      { op: 'stopVoices', at: 0.05 + G128 },
      { op: 'mode', at: 0.055, name: 'victory-tail', rampS: 0.01 },
      { op: 'bus', at: 0.07, value: 1 },
      { op: 'land', from: S(N.finalHit) - 0.02, land: S(N.finalHit), at: VCUT.hit, region: null },
      { op: 'end', at: VCUT.hit + S(N.total - N.finalHit) + 2.5 },   // track end + the 2.5 s reverb
    ] },
    // Victory, silence then the choir (2026-12-08): see silenceThenChoir / VICTORY_CHOIR above. t=0 = the blow.
    victory_end_phrase: silenceThenChoir(VICTORY_CHOIR.victory_end_phrase),
    victory_top_note: silenceThenChoir(VICTORY_CHOIR.victory_top_note),
    victory_loud_choir: silenceThenChoir(VICTORY_CHOIR.victory_loud_choir),
    victory_end_phrase_soft: silenceThenChoir(VICTORY_CHOIR.victory_end_phrase_soft),
    victory_entry_pickup: silenceThenChoir(VICTORY_CHOIR.victory_entry_pickup),
    victory_entry_rise: silenceThenChoir(VICTORY_CHOIR.victory_entry_rise),
    victory_entry_long: silenceThenChoir(VICTORY_CHOIR.victory_entry_long),
    victory_fade_short: silenceThenChoir(VICTORY_CHOIR.victory_fade_short),
    victory_fade_buildup: silenceThenChoir(VICTORY_CHOIR.victory_fade_buildup),
    victory_fade_syllable: silenceThenChoir(VICTORY_CHOIR.victory_fade_syllable),
    victory_fade_mid: silenceThenChoir(VICTORY_CHOIR.victory_fade_mid),
    victory_fade_long: silenceThenChoir(VICTORY_CHOIR.victory_fade_long),
    victory_on_shatter: silenceThenChoir(VICTORY_CHOIR.victory_on_shatter),
    victory_sfx_only: silenceThenChoir(VICTORY_CHOIR.victory_sfx_only),
    // Defeat A: the stems leave one by one (drums 0-1.0 s, orchestra 1.3-2.3 s, bass 2.6-3.8 s), the choir alone holds,
    // then fades 5.5-8.0 s to silence.
    defeat_drain: { kind: 'show', steps: [
      { op: 'mode', at: 0, name: 'drain-1', rampS: 1.0 },
      { op: 'mode', at: 1.3, name: 'drain-2', rampS: 1.0 },
      { op: 'mode', at: 2.6, name: 'drain-3', rampS: 1.2 },
      { op: 'busFade', at: 5.5, durS: 2.5 },
      { op: 'end', at: 8.0 + G128 },
    ] },
    // Defeat B: a 0.6 s drop to a low, filtered bed (no drums, lowpass 420 Hz, -14 dB) that holds under the defeat
    // screen, then fades over 4 s (9-13 s). In game the hold could end earlier when the battle end stops the track.
    defeat_bed: { kind: 'show', steps: [
      { op: 'mode', at: 0, name: 'defeat-bed', rampS: DBED.drop },
      { op: 'busFade', at: DBED.hold, durS: DBED.fade },
      { op: 'end', at: DBED.hold + DBED.fade + G128 },
    ] },
    // Step 3b: the battle end that is not the victory (flee, GM end, defeat for now): the whole bus fades out (equal power)
    // over BATTLE_END_FADE_S from the stop, then the music is over (the session retires; the playlist stop follows).
    battle_end_fade: { kind: 'show', steps: [
      { op: 'busFade', at: 0, durS: BATTLE_END_FADE_S },
      { op: 'end', at: BATTLE_END_FADE_S + G128 },
    ] },
  },
};
export default NIDHOGG_SCORE;
