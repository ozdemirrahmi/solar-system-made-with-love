// Sun, Moon and planets around the globe: look, place and card facts (Turkish).
//
// au           real mean distance from the Sun, in Earth-Sun distances; the
//              scene compresses it (solarSystem.js) but keeps the order.
// start        place on its orbit when the page opens, degrees around the
//              Sun: 0 beyond the Sun, 90 to its left in the start view, 180
//              on the Earth's side. Spread out for the look, not an ephemeris.
// size         apparent diameter in degrees at a typical distance.
//              Exaggerated (real planets are points of light), ordered
//              roughly like the real diameters.
// tilt         axis tilt; it leans toward the Earth at the start (so Saturn's
//              rings open to us) and then keeps its direction in space.
// kind/colors  procedural surface in solarSystem.js; swatch: light and dark
//              edge of the disc in the card.
// facts        labels in strings.js; the numbers are real.
// features     what sets it apart from the others.
// more/details further facts and short texts, shown only in the panel while
//              the camera is at the body (orbitView.js).
// spin         direction it turns in during such a visit (default 1, the
//              usual one; -1 backwards; 0: the Moon keeps facing the Earth).
export const SUN = {
  id: 'sun',
  name: 'Güneş',
  size: 7,
  colors: ['#fff6d8', '#ffc24a', '#ff8a2b'],
  swatch: ['#fff3cc', '#ff9d33'],
  facts: {
    type: 'yıldız (hidrojen ve helyum)',
    earthDistance: '150 milyon km',
    diameter: '1,39 milyon km (Dünya’nın 109 katı)',
    temperature: 'yüzeyi yaklaşık 5.500 °C'
  },
  features: [
    'Güneş Sistemi’ndeki bütün kütlenin %99,8’i tek başına ondadır.',
    'Merkezi yaklaşık 15 milyon °C’dir; orada hidrojen helyuma dönüşür ve ışık doğar.',
    'Işığı Dünya’ya 8 dakika 20 saniyede ulaşır.'
  ],
  more: {
    rotation: 'ekvatorunda yaklaşık 25 Dünya günü',
    gravity: 'Dünya’nın 28 katı; 70 kg’lık biri yaklaşık 2 ton gelirdi',
    age: 'yaklaşık 4,6 milyar yıl'
  },
  details: {
    Yapısı: 'Katı bir yüzeyi yoktur, bir plazma topudur. Kütlesinin yaklaşık %73’ü hidrojen, %25’i helyumdur.',
    Tacı: 'En dıştaki taç tabakası 2 milyon °C’ye ulaşır, yüzeyinden yüzlerce kat sıcaktır. Tam tutulmada Ay’ın çevresinde beyaz bir hale gibi görünür.',
    Keşfi: 'Parker Güneş Sondası 2021’de tacın içinden geçen ilk uzay aracı oldu.',
    Geleceği: 'Yaklaşık 5 milyar yıl sonra şişerek bir kırmızı deve dönüşecek.'
  }
};

// Its orbit is in solarSystem.js.
export const MOON = {
  id: 'moon',
  name: 'Ay',
  kind: 'cratered',
  seas: 1,
  colors: ['#6b6a6d', '#d3cfc8', '#f2efe9'],
  swatch: ['#e6e2da', '#77757a'],
  facts: {
    type: 'Dünya’nın tek doğal uydusu',
    earthDistance: '384.400 km',
    diameter: '3.474 km (Dünya’nın dörtte biri kadar)',
    orbit: 'Dünya çevresinde 27,3 gün',
    temperature: 'gündüz 120 °C, gece −170 °C'
  },
  features: [
    'Bize hep aynı yüzünü gösterir: kendi çevresindeki dönüşü de 27,3 gün sürer.',
    'Denizlerdeki gelgitin asıl nedeni onun çekimidir.',
    'İnsanın Dünya dışında ayak bastığı tek yer: 1969–1972 arasında 12 kişi yürüdü.'
  ],
  more: {
    rotation: '27,3 Dünya günü',
    gravity: 'Dünya’nın altıda biri; 70 kg’lık biri 12 kg gelir',
    air: 'yok denecek kadar ince'
  },
  details: {
    Oluşumu: 'Büyük olasılıkla yaklaşık 4,5 milyar yıl önce, Mars büyüklüğünde bir cismin Dünya’ya çarpmasıyla oluştu.',
    Denizleri: '“Deniz” denen koyu lekelerde su yoktur; bunlar milyarlarca yıl önce katılaşmış lav ovalarıdır.',
    Buzu: 'Kutuplarındaki hiç güneş görmeyen kraterlerde su buzu vardır.',
    Keşfi: 'Apollo görevleri Dünya’ya 382 kg taş ve toprak getirdi.'
  },
  spin: 0
};

export const PLANETS = [
  {
    id: 'mercury',
    name: 'Merkür',
    au: 0.387,
    start: 14,
    size: 0.8,
    tilt: 0,
    kind: 'cratered',
    seas: 0.35,
    colors: ['#6d6763', '#b0a69c', '#d6cec4'],
    swatch: ['#b0a69c', '#5d5854'],
    facts: {
      type: 'kayaç gezegen',
      sunDistance: '58 milyon km',
      earthNearest: '77 milyon km',
      diameter: '4.879 km (Dünya’nın 0,4 katı)',
      year: '88 gün',
      moons: 'yok'
    },
    features: [
      'En küçük ve Güneş’e en yakın gezegen.',
      'Sıcaklık farkı en büyük olan: gündüz 430 °C, gece −180 °C.',
      'İki gün doğumu arası 176 Dünya günü sürer, yani iki Merkür yılı.'
    ],
    more: {
      rotation: '59 Dünya günü',
      gravity: 'Dünya’nın 0,38 katı; 70 kg’lık biri 26 kg gelir',
      air: 'yok denecek kadar ince'
    },
    details: {
      Çekirdeği: 'Dev bir metal çekirdeği vardır: gezegenin yarıçapının yaklaşık %85’ini kaplar.',
      Yüzeyi: 'Ay gibi kraterlerle kaplıdır. Kutuplarında hep gölgede kalan derin kraterlerde su buzu olabilir.',
      Keşfi: 'İlk ziyaretçisi 1974’te Mariner 10 oldu. MESSENGER 2011–2015 arasında yörüngesinde dolandı.'
    }
  },
  {
    id: 'venus',
    name: 'Venüs',
    au: 0.723,
    start: 100,
    size: 1.5,
    tilt: 3,
    kind: 'cloud',
    colors: ['#cfa766', '#f5e6bd', '#f5e6bd'],
    swatch: ['#f5e6bd', '#b98f50'],
    facts: {
      type: 'kayaç gezegen',
      sunDistance: '108 milyon km',
      earthNearest: '38 milyon km',
      diameter: '12.104 km (Dünya’nın 0,95 katı)',
      year: '225 gün',
      moons: 'yok'
    },
    features: [
      'En sıcak gezegen: kalın karbondioksit örtüsü ısıyı hapseder, yüzeyi yaklaşık 465 °C.',
      'Çoğu gezegenin tersine döner; orada Güneş batıdan doğar.',
      'Bulutları sülfürik asittendir.'
    ],
    more: {
      rotation: '243 Dünya günü (ters yönde)',
      gravity: 'Dünya’nın 0,9 katı; 70 kg’lık biri 63 kg gelir',
      air: 'çok kalın, %96’sı karbondioksit'
    },
    details: {
      Günü: 'Kendi çevresinde bir dönüşü, Güneş çevresindeki turundan uzun sürer: 243 güne karşı 225 gün.',
      Basıncı: 'Yüzeyindeki basınç Dünya’dakinin 90 katını aşar, denizin yaklaşık 930 metre altındaki gibidir.',
      Yüzeyi: 'Bulutların altında binlerce yanardağ vardır.',
      Keşfi: 'Venera 7, 1970’te buraya inerek başka bir gezegenin yüzeyinden veri gönderen ilk araç oldu. 1982’de Venera 13 bu sıcağa yaklaşık iki saat dayanabildi.'
    },
    spin: -1
  },
  {
    id: 'mars',
    name: 'Mars',
    au: 1.524,
    start: 215,
    size: 1.3,
    tilt: 25,
    kind: 'rock',
    cap: 0.9,
    colors: ['#8a3c20', '#d47a4c', '#f4ece6'],
    swatch: ['#dd8558', '#7c351c'],
    facts: {
      type: 'kayaç gezegen',
      sunDistance: '228 milyon km',
      earthNearest: '55 milyon km',
      diameter: '6.792 km (Dünya’nın yarısı kadar)',
      year: '687 gün',
      moons: '2'
    },
    features: [
      'Kızıl rengini toprağındaki demir pasından alır.',
      'Güneş Sistemi’nin en büyük yanardağı ondadır: Olympus Dağı, yaklaşık 22 km yüksek.',
      'Bazen bütün gezegeni saran toz fırtınaları çıkar.'
    ],
    more: {
      rotation: '24 saat 37 dakika',
      gravity: 'Dünya’nın 0,38 katı; 70 kg’lık biri 27 kg gelir',
      air: 'çok ince, %96’sı karbondioksit'
    },
    details: {
      Kanyonu: 'Valles Marineris yaklaşık 3.900 km uzunluğundadır, en derin yeri 9 km’yi aşar.',
      Suyu: 'Kurumuş nehir yatakları, deltalar ve göl tabanları bir zamanlar su aktığını gösterir. Bugün kutuplarında su buzu vardır.',
      Uyduları: 'İki küçük uydusunun adları Phobos ve Deimos’tur.',
      Keşfi: 'Ingenuity helikopteri 19 Nisan 2021’de başka bir gezegendeki ilk motorlu uçuşu yaptı, toplam 72 kez uçtu.'
    }
  },
  {
    id: 'jupiter',
    name: 'Jüpiter',
    au: 5.203,
    start: 70,
    size: 3.2,
    tilt: 3,
    kind: 'bands',
    bands: 17,
    spot: true,
    colors: ['#f1e3ca', '#b27c54', '#8d7866'],
    swatch: ['#f1e3ca', '#a4714c'],
    facts: {
      type: 'gaz devi (hidrojen ve helyum)',
      sunDistance: '778 milyon km',
      earthNearest: '590 milyon km',
      diameter: '142.984 km (Dünya’nın 11 katı)',
      year: '12 Dünya yılı',
      moons: 'en az 95'
    },
    features: [
      'En büyük gezegen: öteki yedi gezegenin toplamından 2,5 kat ağır.',
      'Gazdan oluşur, üzerine basılacak katı bir yüzeyi yoktur.',
      'Büyük Kırmızı Leke, Dünya’dan büyük ve 150 yılı aşkın süredir dinmeyen bir fırtınadır.'
    ],
    more: {
      rotation: 'yaklaşık 9 saat 55 dakika, gezegenlerin en kısası',
      gravity: 'Dünya’nın 2,5 katı; 70 kg’lık biri 177 kg gelirdi',
      air: 'hidrojen ve helyum'
    },
    details: {
      Uyduları: 'Galileo 1610’da dört büyük uydusunu gördü: Io, Europa, Ganymede ve Callisto. Ganymede, Merkür’den bile büyüktür.',
      'Gizli okyanus': 'Europa’nın buz kabuğunun altında sıvı sudan bir okyanus olabilir.',
      Halkaları: 'Onun da çok soluk halkaları vardır; 1979’da Voyager 1 keşfetti.',
      'Manyetik alanı': 'Bütün gezegenlerinkinden güçlüdür.',
      Keşfi: 'Juno uzay aracı 2016’da yörüngesine girdi.'
    }
  },
  {
    id: 'saturn',
    name: 'Satürn',
    au: 9.537,
    start: 290,
    size: 2.4,
    tilt: 22,
    kind: 'bands',
    bands: 13,
    ring: true,
    colors: ['#f2dfb4', '#d0ae78', '#b0956a'],
    swatch: ['#f2dfb4', '#b0935f'],
    facts: {
      type: 'gaz devi (hidrojen ve helyum)',
      sunDistance: '1,43 milyar km',
      earthNearest: '1,2 milyar km',
      diameter: '120.536 km (Dünya’nın 9,5 katı)',
      year: '29 Dünya yılı',
      moons: 'en az 274'
    },
    features: [
      'En gösterişli halkalar ondadır: buz ve kaya parçaları, çoğu yerde yalnızca 10 metre kadar kalın.',
      'Sudan daha az yoğun tek gezegen: yeterince büyük bir deniz olsa yüzerdi.',
      'Kuzey kutbunda altıgen biçimli dev bir rüzgâr akımı döner.'
    ],
    more: {
      rotation: 'yaklaşık 10,7 saat',
      gravity: 'Dünya’nın 1,07 katı; 70 kg’lık biri 75 kg gelirdi',
      air: 'hidrojen ve helyum'
    },
    details: {
      Halkaları: 'Halka sistemi gezegenden 282.000 km uzağa kadar uzanır.',
      Titan: 'En büyük uydusudur. Kalın bir atmosferi ve sıvı metan gölleri vardır.',
      Enceladus: 'Bu küçük uydu, buzunun altındaki okyanustan uzaya su püskürtür.',
      Keşfi: 'Cassini 2004–2017 arasında yörüngesinde dolandı, Huygens sondası 2005’te Titan’a indi.'
    }
  },
  {
    id: 'uranus',
    name: 'Uranüs',
    au: 19.19,
    start: 150,
    size: 1.6,
    tilt: 60,
    kind: 'ice',
    colors: ['#8ccbd4', '#bce9ea', '#bce9ea'],
    swatch: ['#c6eeee', '#6fb3be'],
    facts: {
      type: 'buz devi (su, amonyak, metan)',
      sunDistance: '2,87 milyar km',
      earthNearest: '2,6 milyar km',
      diameter: '51.118 km (Dünya’nın 4 katı)',
      year: '84 Dünya yılı',
      moons: 'en az 28'
    },
    features: [
      'Yan yatmış hâlde döner: ekseni 98° eğiktir.',
      'Bu yüzden her kutbu yaklaşık 42 yıl gündüz, 42 yıl gece yaşar.',
      'En soğuk atmosfer ondadır: −224 °C ölçüldü. Rengini metan gazı verir.'
    ],
    more: {
      rotation: '17 saat 14 dakika',
      gravity: 'Dünya’nın 0,89 katı; 70 kg’lık biri 62 kg gelirdi',
      air: 'hidrojen, helyum ve biraz metan'
    },
    details: {
      Halkaları: 'Bilinen 13 soluk halkası vardır; ilkleri 1977’de bulundu.',
      Uyduları: 'Adlarını Shakespeare ve Alexander Pope’un kahramanlarından alırlar.',
      Keşfi: 'Teleskopla bulunan ilk gezegendir; 1781’de William Herschel keşfetti. Yanına giden tek araç 1986’da Voyager 2 oldu.'
    },
    spin: -1
  },
  {
    id: 'neptune',
    name: 'Neptün',
    au: 30.07,
    start: 335,
    size: 1.5,
    tilt: 28,
    kind: 'ice',
    clouds: true,
    colors: ['#3f6fc9', '#79a8e8', '#79a8e8'],
    swatch: ['#86b2ee', '#345fb4'],
    facts: {
      type: 'buz devi (su, amonyak, metan)',
      sunDistance: '4,5 milyar km',
      earthNearest: '4,3 milyar km',
      diameter: '49.528 km (Dünya’nın 3,9 katı)',
      year: '165 Dünya yılı',
      moons: 'en az 16'
    },
    features: [
      'En hızlı rüzgârlar burada eser: saatte 2.000 km’yi aşar.',
      'Güneş’e en uzak gezegen; güneş ışığı ona 4 saatte ulaşır.',
      'Önce matematikle bulundu: 1846’da hesaplanan yere bakılınca görüldü.'
    ],
    more: {
      rotation: 'yaklaşık 16 saat',
      gravity: 'Dünya’nın 1,15 katı; 70 kg’lık biri 80 kg gelirdi',
      air: 'hidrojen, helyum ve biraz metan'
    },
    details: {
      Yılı: '1846’da bulunduktan sonra Güneş çevresindeki ilk turunu ancak 2011’de tamamladı.',
      Triton: 'En büyük uydusu Triton, gezegenin dönüşüne ters yönde dolanır.',
      Fırtınaları: 'Voyager 2’nin gördüğü Büyük Karanlık Leke sonradan kayboldu.',
      Keşfi: 'Yanına giden tek araç 1989’da Voyager 2 oldu.'
    }
  }
];
