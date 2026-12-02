# NOVA TACTICS

Tarayıcıda çalışan, 5'e 5 taktiksel bir nişancı oyunu. 10 özgün ajan, 40 yetenek, 17 silah ve bıçak, 6 rekabetçi harita ve bir antrenman alanı içerir. Dört zorluk seviyesinde yapay zekâ botları var.

**Hiçbir dış dosya kullanılmaz.** Modeller, dokular, gökyüzü, efektler, müzik ve bütün ses efektleri çalışma anında kodla üretilir. Lisanslı ya da başka oyunlardan alınmış hiçbir içerik yoktur.

- **Teknoloji:** Vite, TypeScript, Three.js (WebGL2), three-mesh-bvh (çarpışma ve ışın testleri), Web Audio API
- **Hedef:** Orta segment bir ekran kartında 1080p'de 60+ FPS (Düşük / Orta / Yüksek / Ultra grafik ön ayarları)

---

## Çalıştırma

Gereksinimler: **Node.js 20 veya üzeri** (22 ile test edildi) ve WebGL2 destekleyen güncel bir tarayıcı (Chrome, Edge veya Firefox).

```bash
cd nova-tactics
npm install
npm run dev
```

Ardından tarayıcıda terminalin gösterdiği adresi açın (varsayılan: `http://localhost:5173`).

Üretim derlemesi ve önizleme:

```bash
npm run build      # tip denetimi + üretim derlemesi (dist/)
npm run preview    # derlenmiş sürümü http://localhost:4173 adresinde sunar
```

> İpucu: Fareyi kilitlemek için oyun ekranına tıklayın. 3B konumsal sesleri (düşman ayak sesleri dahil) en iyi kulaklıkla duyarsınız.

---

## Kontroller

Bütün tuşlar **Ayarlar → Tuşlar** bölümünden değiştirilebilir.

| Tuş | Eylem |
| --- | --- |
| W A S D | Hareket |
| Fare | Nişan |
| Sol tık | Ateş / bıçak hafif saldırı / yetenek onayı |
| Sağ tık | Nişan alma, dürbün (iki kademeli dürbünde ikinci basış 5x) / alternatif atış / bıçak ağır saldırı |
| Shift (basılı) | Yürü: sessiz ve daha isabetli |
| Ctrl | Çömel |
| Boşluk | Zıpla (çömelerek zıplama mümkün) |
| R | Şarjör değiştir |
| F | Silahı incele |
| 1 / 2 / 3 / 4 | Ana silah / tabanca / bıçak / bomba |
| C, Q, E, X | Ajan yetenekleri (X = ulti) |
| B | Satın alma menüsü (satın alma süresince) |
| G | Bombayı imha et (basılı tut) / kapı aç-kapat |
| H | Silahı yere bırak |
| Tab | Skor tablosu |
| M | Büyük taktik harita |
| Esc | Duraklat (ayarlar, canlı izleyici sekmesi, maçtan çık) |

**Bombayı kurmak için** bomba bölgesinde 4 tuşuyla bombayı seçin ve sol tıkı basılı tutun (4 saniye).
**Kontrolcü ajanların** harita yetenekleri kuş bakışı taktik haritayı açar: sol tıkla noktaları seçin, sağ tıkla son noktayı geri alın, Enter ile onaylayın.

---

## Oyun modları

| Mod | Açıklama |
| --- | --- |
| **Oyna** | Harita ve bot zorluğunu (Kolay / Normal / Zor / Uzman) seç, ajanını seç (60 saniye), 9 bota karşı 5v5 maç oyna. |
| **Bot maçı izle** | Oyna ekranındaki düğme. 10 bot birbiriyle oynar, kamera onları takip eder (sol ve sağ tık ile oyuncu değiştir). |
| **Antrenman** | Sabit, yana kayan, siper arkasından çıkan ve aniden beliren hedefler. Silah ve ajanı serbestçe değiştir (B), sekme deseni duvarında desenleri öğren, bomba kurma ve imha pratiği yap. |
| **Karakterler** | 10 ajanın 3B önizlemesi, hikâyesi ve sözü. Her yeteneğin canlı demosu oynatılabilir. |
| **Cephanelik** | Silahları 3B olarak döndür ve yakınlaştır. Hasar tablosu, istatistikler ve sekme desenini incele, 3 özgün tema arasından seç. Ajanlara özel 10 bıçak da burada. |
| **Ayarlar** | Hassasiyet, dürbün hassasiyeti, FOV, tuş atamaları, grafik ön ayarları ve ayrıntıları, ses kanalları, nişangah düzenleyici, hasar sayıları. |
| **Canlı izleyici** | Maç sırasında Esc → *CANLI İZLEYİCİ SEKMESİ AÇ* ya da başka bir sekmede `…/#spectate` adresi. Maç, ağ protokolü üzerinden ikinci sekmeye canlı yayınlanır (2B taktik görünüm, skor, öldürme akışı). |

---

## Maç kuralları ve ekonomi

- **13 raunt alan kazanır.** 12. raunttan sonra devre arası olur ve taraflar değişir.
- **12-12'de uzatma** başlar: iki raunt fark gerekir, her uzatma raundunda taraflar değişir ve herkes 5000 ₵ ile başlar.
- Her raunt: **30 sn satın alma** (bölge bariyerleri kapalı), **100 sn raunt süresi**.
- **Bomba:** kurma 4 sn, imha 7 sn. İmhada yarı yolu geçersen ilerleme o noktada kaydedilir. Kurulan bomba 45 saniye sonra 22 metre yarıçapında patlar.
- **Raunt bitişleri:** takım yok edildi, bomba imha edildi, bomba patladı, süre doldu.

| Ekonomi | Kredi |
| --- | --- |
| Başlangıç (her devrenin ilk raundu) | 800 ₵ |
| Raunt galibiyeti | 3000 ₵ |
| Raunt kaybı (1. / 2. / 3.+ üst üste) | 1900 / 2400 / 2900 ₵ |
| Öldürme | 200 ₵ |
| Bomba kurulumu (bütün saldıranlara) | 300 ₵ |
| Üst sınır | 9000 ₵ |

- **Zırh:** Hafif 25 (400 ₵), Ağır 50 (1000 ₵). Zırh, gelen hasarın %66'sını tükenene kadar emer.
- **Satın alma menüsünde** takım arkadaşına tıklayarak ona silah ısmarlayabilirsin. Botlar da silah isteğine cevap verir.
- **İsabet:** kafa, gövde ve bacak hasarları silaha göre değişir. Koşarken isabet ciddi biçimde düşer, yürümek ve çömelmek isabeti artırır.
- Her silahın **öğrenilebilir, sabit bir sekme deseni** vardır. İnce ahşap ve metal duvarlar delinebilir, ağır silahlar daha kalın yüzeylerden geçer.

---

## Ajanlar ve yetenekler

C ve Q satın alınır. E her raunt ücretsiz yenilenir. X (ulti) puanla dolar: öldürme, bomba kurma ve imha puan kazandırır.

### Düellocular

**KORA** · Akra, Gana · *"Güneş doğmadan önce ben oradayım."*
- **C · Kor İzi** (200 ₵): 4 saniyede 50 can yeniler.
- **Q · Güneş Patlaması** (250 ₵, 2 adet): Kavisli ışık küresi, bakanları kör eder.
- **E · Işık Hızı**: Hareket yönüne 8 m atılma.
- **X · Süpernova** (7 puan): 10 sn boyunca daha fazla hasar, hız ve saniyede 5 can.

**VESNA** · Yakutsk, Rusya
- **C · Kristal Kabuk** (200 ₵): Anında 50 geçici zırh.
- **Q · Kar Körlüğü** (250 ₵, 2 adet): Sekebilen buz parçası, görüşü bembeyaz yapar.
- **E · Buz Kayağı**: 9 m kayma, kayarken isabet bozulmaz.
- **X · Kış Muhafızı** (8 puan): 12 sn %40 hasar azaltma, vurduğu düşmanları yavaşlatır.

**DEMİR** · İzmir, Türkiye
- **C · Adrenalin** (250 ₵): Anında 40 can ve 4 sn %15 hız.
- **Q · Ayna Parıltısı** (200 ₵, 2 adet): Nişan noktasında kör edici yansıma.
- **E · Gölge Adımı**: Görüş alanındaki bir noktaya (en fazla 14 m) ışınlanma.
- **X · Kızıl Av** (7 puan): 10 sn boyunca 35 m içindeki düşmanları duvar arkasından görür. Her öldürme süreyi uzatır.

### Öncüler

**MARA** · Cusco, Peru
- **C · Ruh Kuşu** (300 ₵): 30 m uçan kuş, yolunun 7 m yakınındaki düşmanları işaretler.
- **Q · Sarsıntı Dalgası** (250 ₵, 2 adet): Yerden ilerleyen şok dalgası, düşmanları sarsar.
- **E · Yankı Oku**: Saplandığı yerden 2 sonar dalgası yayar, 14 m içindeki düşmanları ortaya çıkarır.
- **X · Kondor Göğü** (7 puan): Bütün haritadaki düşmanları 3 kez art arda ortaya çıkarır.

**TALOS** · Atina, Yunanistan
- **C · Manyetik Darbe** (250 ₵): Sersemletir ve düşman cihazlarını yok eder.
- **Q · Işık Diski** (250 ₵, 2 adet): Duvarlardan seken, kör eden disk.
- **E · Baykuş Tarayıcı**: Havada süzülen ve düşmanları işaretleyen mekanik baykuş.
- **X · Panoptikon** (8 puan): 100°'lik alanı 60 m boyunca duvarların içinden tarar.

### Kontrolcüler

**SELİN** · İstanbul, Türkiye
- **C · Sessizlik Mührü** (200 ₵): 6 m içinde 6 sn yetenek kilidi.
- **Q · Tutulma Küresi** (250 ₵): Duvarlardan geçen küre, görüşü daraltır.
- **E · Boğaz Sisi**: Taktik haritadan seçilen 2 noktaya 15 sn sis.
- **X · Kara Gece** (8 puan): Düşmanların görüşü 7 sn boyunca birkaç metreye iner.

**HALDOR** · Tromsø, Norveç
- **C · Kar Bulutu** (150 ₵, 2 adet): 13 sn karlı sis bulutu.
- **Q · Buz Tarlası** (200 ₵, 2 adet): Alandakiler %45 yavaşlar.
- **E · Fırtına Duvarı**: 18 m uzunluğunda, 12 sn görüş kesen duvar.
- **X · Kutup Kasırgası** (7 puan): 26 m çaplı fırtına, yavaşlatır ve görüşü daraltır.

**TEZCA** · Mexico City, Meksika
- **C · Lav Gölü** (250 ₵): 6 sn boyunca saniyede 35 hasar.
- **Q · Çekim Kuyusu** (200 ₵): Düşmanları merkeze çeker ve yavaşlatır.
- **E · Kül Perdesi**: Taktik haritadan seçilen 3 noktaya 14 sn kül bulutu.
- **X · Volkan Kalbi** (7 puan): Seçilen noktada patlayan volkan, ağır hasar ve kalıcı alevler.

### Gözcüler

**AMARA** · Nairobi, Kenya
- **C · Bariyer Kristali** (300 ₵): 5 m genişliğinde, mermi geçirmeyen kırılabilir duvar.
- **Q · Işık Fenerleri** (200 ₵, 2 adet): 6 m içine gireni ortaya çıkarır ve yavaşlatır.
- **E · Şifa Pınarı**: Takım arkadaşını (yoksa kendini) 4 saniyede 70 can iyileştirir.
- **X · Yeniden Doğuş** (8 puan): Ölmüş bir takım arkadaşını tam canla diriltir.

**KAAN** · Almatı, Kazakistan
- **C · Lazer Teli** (200 ₵, 2 adet): Geçen düşmanı ortaya çıkarır, bağlar ve yavaşlatır.
- **Q · Gözetleme Kamerası** (200 ₵): Tekrar Q ile kameradan bak, düşman işaretle.
- **E · Nöbetçi Taret**: 60°'lik alanı koruyan otomatik taret.
- **X · Karantina** (8 puan): 3.5 sn sonra 24 m içindeki düşmanların silahları 7 sn kilitlenir.

---

## Silahlar

| Silah | Sınıf | Fiyat | Özellik |
| --- | --- | --- | --- |
| KIVILCIM | Tabanca | 0 ₵ | Başlangıç tabancası. Sağ tık: 3 mermilik panik atışı. |
| FISILTI | Tabanca | 400 ₵ | Susturuculu, tam otomatik, kısa menzil. |
| ÜÇLÜ | Tabanca | 450 ₵ | Her tetikte 3'lü seri. |
| DOLU | Tabanca | 500 ₵ | Saçma tabancası, burun buruna yıkıcı. |
| HÜKÜM | Tabanca | 800 ₵ | Ağır kalibre. Zırhlıyı kafadan tek mermide indirir. |
| ARI | Hafif makineli | 950 ₵ | Çok hızlı ateş, koşarken isabetli, uzakta zayıf. |
| ŞAHİN | Hafif makineli | 1600 ₵ | Dürbünlü (1.5x), dengeli, orta mesafe. |
| TOKAT | Pompalı | 900 ₵ | Ucuz, yarı otomatik, ekonomi raundu silahı. |
| FIRTINA | Pompalı | 1850 ₵ | Tam otomatik, tamburlu. |
| ÇAKAL | Tüfek | 1500 ₵ | Ucuz, yarı otomatik, isabetli. |
| ŞİMŞEK | Tüfek | 2050 ₵ | Dürbünlü (1.35x), 3'lü seri. |
| KARAKURT | Tüfek | 2900 ₵ | Her mesafede kafadan tek atış, sert sekme deseni. |
| MELTEM | Tüfek | 2900 ₵ | Susturuculu, yumuşak sekme, uzakta biraz zayıflar. |
| İĞNE | Keskin nişancı | 1100 ₵ | Hızlı sürgü, 3.5x dürbün, kafaya tek atış. |
| ZİRVE | Keskin nişancı | 4700 ₵ | Gövdeye tek atış, iki kademeli dürbün (2.5x / 5x), kalın duvar deler. |
| SİPER | Ağır makineli | 2000 ₵ | 50 mermi, duvar arkası tarama. |
| GİRDAP | Ağır makineli | 3200 ₵ | Döner namlu: ateş ettikçe hızlanır, 100 mermi. |
| BIÇAK | Yakın dövüş | — | Sol tık hafif, sağ tık ağır. Sırttan vuruş daha ölümcüldür. Her ajanın kendi bıçağı var. |

Her silah için standart görünümün yanında üç özgün tema (Kutup Işığı, Obsidyen Taç, Gelgit Devresi) vardır. Tema Cephanelik'ten seçilir ve maçta da görünür.

---

## Haritalar

| Harita | Tema | Bölgeler | Özel mekanik |
| --- | --- | --- | --- |
| **BUZUL ZİRVESİ** | Kar fırtınası altında terk edilmiş dağ araştırma istasyonu (gündüz, kar) | A, B | Hangar ve geçitlerde kapanabilen patlama kapıları |
| **NEON ŞEHİR** | Gece yağmurunda neon sokak pazarı | A, B | Orta sokakta karşı uçları bağlayan iki ışınlanma kapısı |
| **KUM TAPINAĞI** | Kum fırtınasına gömülmüş güneş tapınağı (gün batımı) | A, B | Çökmüş galeride tek yönlü enerji perdesi |
| **FIRTINA LİMANI** | Sağanak altında konteynerler ve demirli yük gemisi | A, B | Depoya açılan, kapatılabilen kepenk |
| **YÖRÜNGE İSTASYONU** | Gezegen yörüngesinde loş uzay istasyonu | A, B | A laboratuvarı ile B kısa arasında ışınlanma kapısı |
| **ESKİ ÇARŞI** | İstanbul esintili kapalı çarşı ve baharat meydanı (altın saat) | A, B, C | Dükkânların arasından geçen tek yönlü kapılar |
| **ANTRENMAN ALANI** | Hareketli hedefler, sekme deseni duvarı, bomba pratiği | — | — |

Her haritanın kendi renk paleti, ışığı, gökyüzü ve hava durumu (kar, yağmur, kum, toz) vardır. Haritalarda orta, uzun ve kısa koridorlar, köşeler, yükseltiler ve rampalar bulunur.

---

## Grafik

- **PBR malzemeler** ve prosedürel dokular (albedo, normal, pürüzlülük)
- **Kademeli gölge haritaları:** ön ayara göre 1 ile 4 kademe, 45 ile 140 m gölge mesafesi
- **Son işleme:** bloom, SSAO (GTAO), renk düzenleme, SMAA / FXAA, vinyet. Hepsi ayrı ayrı açılıp kapatılabilir.
- **Efektler:** namlu alevi, iz mermileri, kıvılcımlar, kurşun delikleri, duman, patlamalar. Kan yerine stilize parlayan isabet efektleri kullanılır.
- **Silah animasyonları:** sallanma, geri tepme, şarjör değiştirme, inceleme (F)
- **Performans:** karakterlerde mesafeye göre detay seviyesi (LOD), görüş alanı ayıklaması, örneklemeli (instanced) dekor, birleştirilmiş statik geometri, havuzlanmış ışıklar ve parçacıklar

## Ses

Bütün sesler Web Audio ile kodla sentezlenir: her silahın kendine ait atış sesi, yüzeye göre ayak sesleri, yetenekler, arayüz ve menü müziği. Sesler HRTF ile 3B konumlanır. Duvar arkasındaki seslere boğuk filtre uygulanır ve harita yankısı eklenir. Ajan sözleri tarayıcının konuşma sentezini kullanır.

---

## Proje yapısı

```
src/
  core/     uygulama döngüsü, ayarlar, girdi, maç, ekonomi, bomba, simülasyon
  render/   renderer, gölgeler, son işleme, gökyüzü, dokular, malzemeler, parçacıklar, hava
  player/   hareket fiziği, oyuncu kontrolü, silah görünümü (viewmodel), yetenek kullanımı
  agents/   ajan tanımları, karakter modeli, 40 yeteneğin uygulaması
  weapons/  silah tanımları, sekme desenleri, balistik, modeller, temalar
  maps/     harita oluşturucu, temalar, mekanikler (kapı, ışınlanma, tek yönlü perde)
  ai/       navmesh, bot beyni, takım stratejisi, bot ekonomisi, zorluk seviyeleri
  ui/       HUD, menüler, satın alma, mini harita, skor tablosu, maç sonu, cephanelik
  audio/    sentezleyici, ses bankası, 3B ses motoru
  net/      ikili anlık görüntü protokolü, aktarım katmanları, maç yayıncısı, canlı izleyici
tools/
  mapgen.py         harita tasarım DSL'i → src/maps/layouts.ts
  smoke.mjs         başsız tarayıcı test koşucusu (tools/scenarios/*.mjs)
  net-test.mjs      iki sekmeli canlı yayın testi
  balance.ts        silah öldürme süresi (TTK) raporu
```

### Geliştirici adresleri

| Adres | İçerik |
| --- | --- |
| `#range` | Doğrudan antrenman alanı |
| `#match=<harita>` | Doğrudan maç (ör. `#match=bazaar`) |
| `#watch=<harita>` | Doğrudan bot maçı izleme |
| `#spectate` | Canlı izleyici |
| `#map=<harita>` | Harita gezintisi (test alanı) |
| `#sandbox`, `#gallery` | Grafik ve oynanış test sahneleri |

### Testler

```bash
npm run build
npx vite preview --port 4173 &
node tools/smoke.mjs http://localhost:4173/ ./shots ui                      # menüler ve maç arayüzü
ROUNDS=24 node tools/smoke.mjs "http://localhost:4173/#watch=harbor" ./shots balance   # botlarla denge simülasyonu
node tools/smoke.mjs "http://localhost:4173/#watch=bazaar" ./shots perfmaps  # çizim çağrısı ve üçgen ölçümü
node tools/net-test.mjs http://localhost:4173/ ./shots                       # canlı yayın testi
```
