import type { Role } from '../core/types';
import type { AgentLook } from './CharacterModel';
import type { AbilitySoundKind } from '../audio/SoundBank';

export type AbilityKey = 'C' | 'Q' | 'E' | 'X';
export type Targeting = 'instant' | 'throw' | 'place' | 'map' | 'ally';

export interface AbilityDef {
  key: AbilityKey;
  id: string; // implementation id
  name: string;
  desc: string;
  cost: number; // credits per charge (C/Q), 0 for E/X
  maxCharges: number;
  freeCharges: number; // charges granted every round for free (E signature)
  ultPoints?: number;
  targeting: Targeting;
  color: string;
  sound: { kind: AbilitySoundKind; pitch: number; dur: number };
  icon: string; // SVG path data (24x24 viewbox)
  /** Bot usage hint. */
  botUse: 'flash' | 'smoke' | 'recon' | 'heal' | 'mobility' | 'damage' | 'slow' | 'trap' | 'buff' | 'wall' | 'ult-recon' | 'ult-zone' | 'revive' | 'debuff';
}

export interface AgentDef {
  id: string;
  name: string;
  role: Role;
  origin: string;
  color: string;
  bio: string;
  quote: string;
  look: AgentLook;
  knifeStyle: number;
  voicePitch: number;
  abilities: AbilityDef[]; // [C, Q, E, X]
}

// compact SVG icon paths (original glyphs)
const I = {
  flame: 'M12 2c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 1 1 2 2 2 4 1-2 1-4 1-7z',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2',
  dash: 'M3 12h11M3 8h8M3 16h8M14 6l7 6-7 6z',
  star: 'M12 2l3 7 7 .5-5.5 4.5 2 7.5L12 17l-6.5 4.5 2-7.5L2 9.5 9 9z',
  shield: 'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z',
  shard: 'M12 2l4 8-4 12-4-12z',
  slide: 'M2 18h20M4 14c4 0 6-6 10-6h6',
  crystal: 'M12 2l6 6-6 14-6-14zM6 8h12',
  pulse: 'M2 12h4l2-6 4 12 2-6h8',
  mirror: 'M7 3h10v18H7zM10 7l4 4M10 12l4 4',
  step: 'M5 19c3-1 4-4 4-7s2-6 6-6M15 6l3-3M15 6l3 3',
  eye: 'M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  bird: 'M2 12c4-1 6-5 10-5s6 4 10 5c-4 0-6 3-10 3S6 12 2 12z',
  wave: 'M2 15c3 0 3-6 6-6s3 6 6 6 3-6 6-6',
  arrow: 'M3 21L19 5M13 5h6v6M7 17l-3 1 1-3',
  sky: 'M3 12a9 9 0 0 1 18 0M6 12a6 6 0 0 1 12 0M9 12a3 3 0 0 1 6 0M12 12v9',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  disc: 'M12 4a8 4 0 1 0 0 8 8 4 0 0 0 0-8zM4 8v4c0 2 3.6 4 8 4s8-2 8-4V8',
  owl: 'M6 4l3 3h6l3-3v9a6 6 0 0 1-12 0zM9 11h.01M15 11h.01',
  cone: 'M12 12L22 4v16zM12 12a1 1 0 1 0 0-.01',
  seal: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 8l8 8M16 8l-8 8',
  orb: 'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM2 12h4M18 12h4',
  cloud: 'M6 18h11a4 4 0 0 0 0-8 6 6 0 0 0-11.5 1.5A3.5 3.5 0 0 0 6 18z',
  moon: 'M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z',
  snow: 'M12 2v20M4 6l16 12M20 6L4 18',
  ice: 'M3 20h18L16 9l-3 4-2-6z',
  wall: 'M3 7h18v10H3zM3 12h18M9 7v5M15 12v5',
  storm: 'M4 12a8 8 0 1 1 8 8M12 6a6 6 0 1 0 6 6M12 10a2 2 0 1 0 2 2',
  lava: 'M3 18c3 0 3-3 6-3s3 3 6 3 3-3 6-3M8 12l2-6 2 3 2-5 2 8',
  well: 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 11a1 1 0 1 0 1 1',
  volcano: 'M2 21h20L15 9h-6zM10 6l2-4 2 4M8 4l1 2M16 4l-1 2',
  barrier: 'M4 21V8l8-5 8 5v13zM8 21v-8h8v8',
  lantern: 'M9 3h6M8 6h8l-1 12H9zM12 9v6M10 21h4',
  heal: 'M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z',
  revive: 'M12 21s-8-5-8-11a5 5 0 0 1 8-3 5 5 0 0 1 8 3c0 6-8 11-8 11zM12 8v6M9 11h6',
  wire: 'M2 12h20M2 8v8M22 8v8M8 12l2-2 2 4 2-2',
  cam: 'M3 7h12v10H3zM15 10l6-3v10l-6-3z',
  turret: 'M5 21h14M8 21l2-6h4l2 6M10 15V9h4v6M14 11h7',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4M12 15v2',
};

const A = (a: Omit<AbilityDef, 'sound'> & { sound: [AbilitySoundKind, number, number] }): AbilityDef => ({ ...a, sound: { kind: a.sound[0], pitch: a.sound[1], dur: a.sound[2] } });

export const AGENTS: AgentDef[] = [
  // ======================================================== DUELISTS
  {
    id: 'kora', name: 'KORA', role: 'duelist', origin: 'Akra, Gana', color: '#ff8a2a',
    bio: 'Akra’nın çatılarında büyüyen bir kurye. Bir güneş enerjisi santralindeki kazada vücudu ışığı depolamayı öğrendi. Şimdi o ışığı hız ve öfkeye çeviriyor.',
    quote: 'Güneş doğmadan önce ben oradayım.',
    look: { primary: '#2b1f1a', secondary: '#ff8a2a', skin: '#6b4430', accent: '#ffb347', hairColor: '#120c08', hair: 'spiky', headgear: 'goggles', shoulder: 'scarf', back: 'none', coat: false, build: 1.0, bodyType: 'slim' },
    knifeStyle: 0, voicePitch: 1.1,
    abilities: [
      A({ key: 'C', id: 'emberHeal', name: 'Kor İzi', desc: 'Vücudundaki ışığı yakarak 4 saniyede 50 can yeniler.', cost: 200, maxCharges: 1, freeCharges: 0, targeting: 'instant', color: '#ffb347', sound: ['fire', 1.2, 1.4], icon: I.flame, botUse: 'heal' }),
      A({ key: 'Q', id: 'solarFlare', name: 'Güneş Patlaması', desc: 'Kavis çizerek yükselen bir ışık küresi fırlatır; 0.5 saniye sonra patlayıp bakanları kör eder.', cost: 250, maxCharges: 2, freeCharges: 0, targeting: 'throw', color: '#fff1b0', sound: ['pop', 1.3, 0.9], icon: I.sun, botUse: 'flash' }),
      A({ key: 'E', id: 'lightDash', name: 'Işık Hızı', desc: 'Hareket yönüne doğru ışık hızında 8 metre atılır. Her raunt ücretsiz yenilenir.', cost: 0, maxCharges: 1, freeCharges: 1, targeting: 'instant', color: '#ff8a2a', sound: ['whoosh', 1.4, 0.45], icon: I.dash, botUse: 'mobility' }),
      A({ key: 'X', id: 'supernova', name: 'Süpernova', desc: '10 saniye boyunca güneş gibi parlar: daha fazla hasar, hız ve saniyede 5 can yenilenmesi.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 7, targeting: 'instant', color: '#ffd166', sound: ['thunder', 1.4, 2.2], icon: I.star, botUse: 'buff' }),
    ],
  },
  {
    id: 'vesna', name: 'VESNA', role: 'duelist', origin: 'Yakutsk, Rusya', color: '#8fe3ff',
    bio: 'Sibirya’daki bir buzul istasyonunun hayatta kalan tek araştırmacısı. Buzun içindeki kadim bir kristal ona soğuğu bükme gücü verdi.',
    quote: 'Soğuk sabırlıdır. Ben değilim.',
    look: { primary: '#dfe9f2', secondary: '#3b6c8f', skin: '#f0d6c8', accent: '#8fe3ff', hairColor: '#e8eef5', hair: 'braid', headgear: 'none', shoulder: 'armor', back: 'none', coat: true, build: 0.98, bodyType: 'slim' },
    knifeStyle: 5, voicePitch: 1.25,
    abilities: [
      A({ key: 'C', id: 'crystalShell', name: 'Kristal Kabuk', desc: 'Vücudunu buz kristaliyle kaplar: anında 50 geçici zırh kazanır.', cost: 200, maxCharges: 1, freeCharges: 0, targeting: 'instant', color: '#bff3ff', sound: ['crystal', 1.0, 1.0], icon: I.shield, botUse: 'heal' }),
      A({ key: 'Q', id: 'snowblind', name: 'Kar Körlüğü', desc: 'Sekebilen bir buz parçası atar; yere düştükten 0.8 saniye sonra parçalanıp görüşü bembeyaz yapar.', cost: 250, maxCharges: 2, freeCharges: 0, targeting: 'throw', color: '#e6fbff', sound: ['ice', 1.0, 1.0], icon: I.shard, botUse: 'flash' }),
      A({ key: 'E', id: 'iceSlide', name: 'Buz Kayağı', desc: 'Buz izi bırakarak alçaktan 9 metre kayar; kayarken isabeti bozulmaz.', cost: 0, maxCharges: 1, freeCharges: 1, targeting: 'instant', color: '#8fe3ff', sound: ['wind', 1.5, 0.7], icon: I.slide, botUse: 'mobility' }),
      A({ key: 'X', id: 'winterGuard', name: 'Kış Muhafızı', desc: '12 saniye boyunca buz zırhına bürünür: %40 daha az hasar alır ve vurduğu düşmanları yavaşlatır.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 8, targeting: 'instant', color: '#b4f0ff', sound: ['crystal', 0.6, 2.0], icon: I.crystal, botUse: 'buff' }),
    ],
  },
  {
    id: 'demir', name: 'DEMİR', role: 'duelist', origin: 'İzmir, Türkiye', color: '#ff3b4e',
    bio: 'Kordon’un parkur efsanesi. Deneysel bir faz cihazı onu gölgelerin arasında adım adım ışınlanabilen bir avcıya dönüştürdü.',
    quote: 'Beni gördüysen, çok geç kaldın.',
    look: { primary: '#141418', secondary: '#ff3b4e', skin: '#c8956f', accent: '#ff3b4e', hairColor: '#1a1110', hair: 'mohawk', headgear: 'mask', shoulder: 'pads', back: 'none', coat: true, build: 1.02, bodyType: 'regular' },
    knifeStyle: 9, voicePitch: 0.9,
    abilities: [
      A({ key: 'C', id: 'adrenaline', name: 'Adrenalin', desc: 'Anında 40 can yeniler ve 4 saniye boyunca %15 daha hızlı koşar.', cost: 250, maxCharges: 1, freeCharges: 0, targeting: 'instant', color: '#ff5566', sound: ['pulse', 1.2, 0.9], icon: I.pulse, botUse: 'heal' }),
      A({ key: 'Q', id: 'mirrorFlash', name: 'Ayna Parıltısı', desc: 'Nişan aldığı noktaya (en fazla 12 m) bir ayna parçası fırlatır; 0.35 saniye sonra kör edici ışık yansıtır.', cost: 200, maxCharges: 2, freeCharges: 0, targeting: 'throw', color: '#ffe0e6', sound: ['shimmer', 1.3, 0.9], icon: I.mirror, botUse: 'flash' }),
      A({ key: 'E', id: 'shadowStep', name: 'Gölge Adımı', desc: 'Görüş alanındaki bir noktaya (en fazla 14 m) yarım saniyede ışınlanır.', cost: 0, maxCharges: 1, freeCharges: 1, targeting: 'place', color: '#b0123a', sound: ['void', 1.6, 0.9], icon: I.step, botUse: 'mobility' }),
      A({ key: 'X', id: 'crimsonHunt', name: 'Kızıl Av', desc: '10 saniye boyunca 35 m içindeki tüm düşmanları duvar arkasından görür ve daha hızlı hareket eder; her öldürme süreyi uzatır.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 7, targeting: 'instant', color: '#ff1f3d', sound: ['thunder', 0.9, 2.0], icon: I.eye, botUse: 'buff' }),
    ],
  },
  // ======================================================== INITIATORS
  {
    id: 'mara', name: 'MARA', role: 'initiator', origin: 'Cusco, Peru', color: '#2fe39a',
    bio: 'And Dağları’nın iz sürücüsü. Biyolüminesan bir kondorla kurduğu bağ sayesinde avını duvarların ötesinden bile hisseder.',
    quote: 'Rüzgâr nereye saklandığını bana çoktan fısıldadı.',
    look: { primary: '#26402f', secondary: '#c79a4b', skin: '#a5714e', accent: '#2fe39a', hairColor: '#0d0907', hair: 'long', headgear: 'hood', shoulder: 'cape', back: 'quiver', coat: false, build: 1.0, bodyType: 'regular' },
    knifeStyle: 1, voicePitch: 1.05,
    abilities: [
      A({ key: 'C', id: 'spiritBird', name: 'Ruh Kuşu', desc: 'Nişan yönünde 30 m uçan parlayan bir kuş salar; geçtiği yolun 7 m yakınındaki düşmanları 4 saniye işaretler.', cost: 300, maxCharges: 1, freeCharges: 0, targeting: 'throw', color: '#7bffcf', sound: ['chime', 1.4, 1.2], icon: I.bird, botUse: 'recon' }),
      A({ key: 'Q', id: 'quakeWave', name: 'Sarsıntı Dalgası', desc: 'Yerden ilerleyen bir şok dalgası yollar; yakaladığı düşmanlar 3 saniye sarsılır (bulanık görüş, bozuk isabet).', cost: 250, maxCharges: 2, freeCharges: 0, targeting: 'throw', color: '#c7ff7b', sound: ['thunder', 0.7, 1.2], icon: I.wave, botUse: 'debuff' }),
      A({ key: 'E', id: 'echoArrow', name: 'Yankı Oku', desc: 'Değdiği yüzeye saplanan bir ok atar; 2 kez sonar dalgası yayıp 14 m içindeki düşmanları duvar arkasından ortaya çıkarır.', cost: 0, maxCharges: 1, freeCharges: 1, targeting: 'throw', color: '#2fe39a', sound: ['sonar', 1.0, 1.4], icon: I.arrow, botUse: 'recon' }),
      A({ key: 'X', id: 'condorSky', name: 'Kondor Göğü', desc: 'Kondor gökyüzünü kaplar: tüm haritadaki düşmanları 3 kez art arda ortaya çıkarır.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 7, targeting: 'instant', color: '#4dffb5', sound: ['sonar', 0.6, 2.4], icon: I.sky, botUse: 'ult-recon' }),
    ],
  },
  {
    id: 'talos', name: 'TALOS', role: 'initiator', origin: 'Atina, Yunanistan', color: '#ffc24a',
    bio: 'Antik otomatlardan ilham alan dâhi bir mühendis. Bronz kanatlı baykuşları ve manyetik diskleriyle savaş alanını bir satranç tahtasına çevirir.',
    quote: 'Her hamleni üç hamle önceden hesapladım.',
    look: { primary: '#3d3326', secondary: '#c48a2c', skin: '#d6a77f', accent: '#ffc24a', hairColor: '#2e2015', hair: 'short', headgear: 'visor', shoulder: 'pads', back: 'antenna', coat: false, build: 1.04, bodyType: 'heavy' },
    knifeStyle: 7, voicePitch: 0.85,
    abilities: [
      A({ key: 'C', id: 'magPulse', name: 'Manyetik Darbe', desc: 'Sekebilen bir manyetik bomba atar; 1.2 saniye sonra patlayıp 6 m içindeki düşmanları sersemletir ve düşman cihazlarını yok eder.', cost: 250, maxCharges: 1, freeCharges: 0, targeting: 'throw', color: '#ffe066', sound: ['electric', 1.0, 1.2], icon: I.bolt, botUse: 'debuff' }),
      A({ key: 'Q', id: 'flashDisc', name: 'Işık Diski', desc: 'Duvarlardan seken bir disk fırlatır; 0.9 saniye sonra kör edici bir parlamayla patlar.', cost: 250, maxCharges: 2, freeCharges: 0, targeting: 'throw', color: '#fff6c8', sound: ['zap', 1.2, 0.8], icon: I.disc, botUse: 'flash' }),
      A({ key: 'E', id: 'owlScanner', name: 'Baykuş Tarayıcı', desc: 'Nişan noktasında 5 saniye havada süzülen mekanik bir baykuş bırakır; gördüğü düşmanları işaretler. Vurularak yok edilebilir.', cost: 0, maxCharges: 1, freeCharges: 1, targeting: 'throw', color: '#ffc24a', sound: ['drone', 1.3, 1.0], icon: I.owl, botUse: 'recon' }),
      A({ key: 'X', id: 'panopticon', name: 'Panoptikon', desc: 'Önündeki 100°’lik alanı 60 m boyunca duvarların içinden süpüren dev bir tarama ışını gönderir; yakalanan düşmanlar 5 saniye görünür.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 8, targeting: 'instant', color: '#ffd966', sound: ['drone', 0.7, 2.6], icon: I.cone, botUse: 'ult-recon' }),
    ],
  },
  // ======================================================== CONTROLLERS
  {
    id: 'selin', name: 'SELİN', role: 'controller', origin: 'İstanbul, Türkiye', color: '#9b6bff',
    bio: 'Boğaz’ın sisli gecelerinde büyüyen bir kaptan kızı. Gece sisini şekillendirmeyi babasının eski seyir defterindeki gizemli çizimlerden öğrendi.',
    quote: 'Sis çöktüğünde şehir benimdir.',
    look: { primary: '#211a38', secondary: '#9b6bff', skin: '#e2b896', accent: '#b89bff', hairColor: '#2a1a12', hair: 'bun', headgear: 'none', shoulder: 'cape', back: 'orb', coat: true, build: 1.0, bodyType: 'slim' },
    knifeStyle: 4, voicePitch: 1.15,
    abilities: [
      A({ key: 'C', id: 'silenceSeal', name: 'Sessizlik Mührü', desc: 'Yere düşünce açılan bir mühür atar; 6 m içindeki düşmanlar 6 saniye yetenek kullanamaz.', cost: 200, maxCharges: 1, freeCharges: 0, targeting: 'throw', color: '#c4a8ff', sound: ['gong', 1.4, 1.4], icon: I.seal, botUse: 'debuff' }),
      A({ key: 'Q', id: 'eclipseOrb', name: 'Tutulma Küresi', desc: 'Duvarların içinden geçen karanlık bir küre gönderir; değdiği düşmanların görüşü 3.5 saniye daralır.', cost: 250, maxCharges: 1, freeCharges: 0, targeting: 'throw', color: '#5b2bd6', sound: ['void', 1.3, 1.2], icon: I.orb, botUse: 'debuff' }),
      A({ key: 'E', id: 'mapSmokes', name: 'Boğaz Sisi', desc: 'Kuş bakışı taktik haritadan seçtiğin en fazla 2 noktaya 15 saniyelik yoğun sis bulutları gönderir.', cost: 0, maxCharges: 2, freeCharges: 2, targeting: 'map', color: '#8c7fb8', sound: ['hiss', 0.9, 1.6], icon: I.cloud, botUse: 'smoke' }),
      A({ key: 'X', id: 'darkNight', name: 'Kara Gece', desc: 'Tüm haritayı karanlığa gömer: düşmanların görüşü 7 saniye boyunca birkaç metreye iner.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 8, targeting: 'instant', color: '#3a1d7a', sound: ['void', 0.5, 3.0], icon: I.moon, botUse: 'ult-zone' }),
    ],
  },
  {
    id: 'haldor', name: 'HALDOR', role: 'controller', origin: 'Tromsø, Norveç', color: '#b7d4e8',
    bio: 'Kuzey Kutbu’ndaki terk edilmiş bir fenerin son bekçisi. Kutup fırtınalarını dinleye dinleye onları çağırmayı öğrendi.',
    quote: 'Fırtına geliyor. Ve ben onun sesiyim.',
    look: { primary: '#5b6b7a', secondary: '#dfe8ef', skin: '#e8c4aa', accent: '#bfe6ff', hairColor: '#b8a27a', hair: 'long', headgear: 'helmet', shoulder: 'armor', back: 'tank', coat: true, build: 1.08, bodyType: 'heavy' },
    knifeStyle: 3, voicePitch: 0.75,
    abilities: [
      A({ key: 'C', id: 'snowCloud', name: 'Kar Bulutu', desc: 'Yere değince 13 saniyelik karlı bir sis bulutuna dönüşen bir kapsül fırlatır.', cost: 150, maxCharges: 2, freeCharges: 0, targeting: 'throw', color: '#e8f4ff', sound: ['hiss', 1.2, 1.4], icon: I.snow, botUse: 'smoke' }),
      A({ key: 'Q', id: 'frostField', name: 'Buz Tarlası', desc: 'Yere buz tabakası yayan bir küre atar; alandakiler 7 saniye boyunca %45 yavaşlar.', cost: 200, maxCharges: 2, freeCharges: 0, targeting: 'throw', color: '#9fd8ff', sound: ['ice', 0.7, 1.2], icon: I.ice, botUse: 'slow' }),
      A({ key: 'E', id: 'stormWall', name: 'Fırtına Duvarı', desc: 'Nişan doğrultusunda 18 m uzunluğunda, 12 saniye görüşü kesen bir kar fırtınası duvarı yükseltir.', cost: 0, maxCharges: 1, freeCharges: 1, targeting: 'place', color: '#cfe6f7', sound: ['wind', 0.8, 1.8], icon: I.wall, botUse: 'wall' }),
      A({ key: 'X', id: 'polarVortex', name: 'Kutup Kasırgası', desc: 'Hedef noktada 26 m çaplı dev bir kar fırtınası kopar; içindeki düşmanlar 10 saniye yavaşlar ve görüşleri daralır.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 7, targeting: 'map', color: '#dff3ff', sound: ['wind', 0.5, 3.0], icon: I.storm, botUse: 'ult-zone' }),
    ],
  },
  {
    id: 'tezca', name: 'TEZCA', role: 'controller', origin: 'Mexico City, Meksika', color: '#ff6a2a',
    bio: 'Bir volkanologun kızı; Popocatépetl’in eteklerinde obsidyen ve lavla konuşmayı öğrendi. Küller onun perdesi, magma onun öfkesi.',
    quote: 'Toprağın altında uyuyan ateşi uyandırdın.',
    look: { primary: '#1a1414', secondary: '#3a2a26', skin: '#a8724f', accent: '#ff6a2a', hairColor: '#0b0808', hair: 'long', headgear: 'horns', shoulder: 'pads', back: 'none', coat: true, build: 1.0, bodyType: 'regular' },
    knifeStyle: 6, voicePitch: 1.0,
    abilities: [
      A({ key: 'C', id: 'lavaPool', name: 'Lav Gölü', desc: 'Düştüğü yerde 6 saniye boyunca saniyede 35 hasar veren bir lav gölü açan obsidyen bir küre atar.', cost: 250, maxCharges: 1, freeCharges: 0, targeting: 'throw', color: '#ff6a2a', sound: ['fire', 0.9, 1.6], icon: I.lava, botUse: 'damage' }),
      A({ key: 'Q', id: 'gravityWell', name: 'Çekim Kuyusu', desc: 'Yerde açılan bir girdap 5 saniye boyunca düşmanları merkezine çeker ve yavaşlatır.', cost: 200, maxCharges: 1, freeCharges: 0, targeting: 'throw', color: '#c2410c', sound: ['void', 1.0, 1.6], icon: I.well, botUse: 'slow' }),
      A({ key: 'E', id: 'ashClouds', name: 'Kül Perdesi', desc: 'Kuş bakışı taktik haritadan seçtiğin en fazla 3 noktaya 14 saniyelik kül bulutları yağdırır.', cost: 0, maxCharges: 3, freeCharges: 3, targeting: 'map', color: '#5a4a44', sound: ['hiss', 0.7, 1.6], icon: I.cloud, botUse: 'smoke' }),
      A({ key: 'X', id: 'volcanoHeart', name: 'Volkan Kalbi', desc: 'Taktik haritadan seçilen noktada 2.5 saniye sonra bir volkan patlar: 8 m içine ağır hasar ve kalıcı alevler.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 7, targeting: 'map', color: '#ff3d00', sound: ['boom', 0.6, 2.4], icon: I.volcano, botUse: 'ult-zone' }),
    ],
  },
  // ======================================================== SENTINELS
  {
    id: 'amara', name: 'AMARA', role: 'sentinel', origin: 'Nairobi, Kenya', color: '#5ff2e0',
    bio: 'Biyoteknoloji alanında harika çocuk olarak anılan bir sahra cerrahı. Yaşayan kristallerle yaraları kapatır, düşmüş dostlarını hayata döndürür.',
    quote: 'Kimse bu takımdan geride kalmayacak.',
    look: { primary: '#eef4f2', secondary: '#1f8f86', skin: '#5a3824', accent: '#5ff2e0', hairColor: '#0a0706', hair: 'bun', headgear: 'halo', shoulder: 'none', back: 'wings', coat: true, build: 0.98, bodyType: 'slim' },
    knifeStyle: 2, voicePitch: 1.2,
    abilities: [
      A({ key: 'C', id: 'barrierCrystal', name: 'Bariyer Kristali', desc: 'Nişan noktasında yürünemeyen ve mermi geçirmeyen 5 m genişliğinde bir kristal duvar büyütür (25 sn, kırılabilir).', cost: 300, maxCharges: 1, freeCharges: 0, targeting: 'place', color: '#9ffff2', sound: ['crystal', 0.8, 1.4], icon: I.barrier, botUse: 'wall' }),
      A({ key: 'Q', id: 'lanterns', name: 'Işık Fenerleri', desc: 'Yüzeye yapışan bir fener atar; 6 m içine giren düşmanlar 3 saniye ortaya çıkar ve yavaşlar. Vurularak yok edilebilir.', cost: 200, maxCharges: 2, freeCharges: 0, targeting: 'throw', color: '#7ff5ff', sound: ['chime', 1.1, 1.0], icon: I.lantern, botUse: 'trap' }),
      A({ key: 'E', id: 'healingSpring', name: 'Şifa Pınarı', desc: 'Nişan aldığı takım arkadaşını (yoksa kendini) 4 saniyede 70 can iyileştirir.', cost: 0, maxCharges: 1, freeCharges: 1, targeting: 'ally', color: '#5ff2e0', sound: ['heal', 1.0, 1.4], icon: I.heal, botUse: 'heal' }),
      A({ key: 'X', id: 'rebirth', name: 'Yeniden Doğuş', desc: 'Ölmüş bir takım arkadaşını tam canla hayata döndürür.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 8, targeting: 'ally', color: '#a8fff4', sound: ['heal', 0.6, 2.4], icon: I.revive, botUse: 'revive' }),
    ],
  },
  {
    id: 'kaan', name: 'KAAN', role: 'sentinel', origin: 'Almatı, Kazakistan', color: '#b6e34a',
    bio: 'Bozkırın en genç savunma mühendisi. Kendi yaptığı lazer telleri, kameraları ve taretleriyle bir bölgeyi kimsenin geçemeyeceği bir kaleye çevirir.',
    quote: 'Bu bölge kapalı. Kalıcı olarak.',
    look: { primary: '#3b4a2a', secondary: '#8a9a5b', skin: '#d7b08a', accent: '#b6e34a', hairColor: '#120d08', hair: 'short', headgear: 'cap', shoulder: 'pads', back: 'pack', coat: false, build: 1.03, bodyType: 'regular' },
    knifeStyle: 8, voicePitch: 0.95,
    abilities: [
      A({ key: 'C', id: 'laserWire', name: 'Lazer Teli', desc: 'Bir duvara iki duvar arasında uzanan görünmeze yakın bir lazer teli kurar; geçen düşman ortaya çıkar ve 3 saniye bağlanıp yavaşlar.', cost: 200, maxCharges: 2, freeCharges: 0, targeting: 'place', color: '#d6ff5a', sound: ['electric', 1.6, 0.8], icon: I.wire, botUse: 'trap' }),
      A({ key: 'Q', id: 'watcherCam', name: 'Gözetleme Kamerası', desc: 'Duvara bir kamera yerleştirir. Tekrar Q’ya basarak kameradan bakabilir, gördüğü düşmanları işaretleyebilirsin.', cost: 200, maxCharges: 1, freeCharges: 0, targeting: 'place', color: '#b6e34a', sound: ['deploy', 1.2, 0.8], icon: I.cam, botUse: 'trap' }),
      A({ key: 'E', id: 'sentryTurret', name: 'Nöbetçi Taret', desc: 'Önündeki 60°’lik alanı koruyan ve düşmanlara ateş eden otomatik bir taret kurar.', cost: 0, maxCharges: 1, freeCharges: 1, targeting: 'place', color: '#9ccf2a', sound: ['deploy', 0.9, 1.0], icon: I.turret, botUse: 'trap' }),
      A({ key: 'X', id: 'quarantine', name: 'Karantina', desc: 'Bir karantina cihazı kurar; 3.5 saniye sonra 24 m içindeki düşmanların silahları 7 saniye kilitlenir ve yavaşlarlar.', cost: 0, maxCharges: 1, freeCharges: 0, ultPoints: 8, targeting: 'place', color: '#d9ff6b', sound: ['alarm', 1.0, 3.5], icon: I.lock, botUse: 'ult-zone' }),
    ],
  },
];

export const AGENT_MAP = new Map(AGENTS.map((a) => [a.id, a]));
export function agent(id: string): AgentDef {
  return AGENT_MAP.get(id) ?? AGENTS[0];
}

export const ROLE_ICON: Record<Role, string> = {
  duelist: 'M4 20L20 4M14 4h6v6M4 14l6 6M3 21l3-3',
  initiator: 'M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z',
  controller: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  sentinel: 'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z',
};
