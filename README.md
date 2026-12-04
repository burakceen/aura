# Aura Ambiyans

**LAMP&FRGN** uygulamasıyla çalışan **"Pocket Link"** araç içi ambiyans LED kutuları için Bluetooth kontrol uygulaması (ör. For-X "Car Symphony Streamer" X-24LED64P; cihaz adı "Pocket Link CTH2-12").

Komutlar üreticinin Android uygulamasından (LAMP&FRGN 1.3.3, `com.szraise.carled`, Shenzhen Ruizhicheng) birebir çıkarıldı. Aura ışıklara orijinal uygulamayla aynı paketleri gönderir; kutuda değişiklik veya kurulum gerekmez.

## Özellikler

- **Ana sayfa:** aracın içini yukarıdan gösteren canlı önizleme, açma/kapama, %1–100 parlaklık, iki bölgeyi ayrı ayarlama, öne çıkan presetler.
- **Aura Efektleri (14, yeni):** kutunun efektlerinden Aura'nın kurduğu yeni efektler. Aura saniyede 10 kez efektin hızını, akış yönünü ve iki bölgenin parlaklığını ayrı ayrı ayarlar; böylece kutuda olmayan hareketler çıkar: hızlanıp ışık hızına çıkan yıldızlar (**Işık Hızı**), hızlanıp yön değiştiren **Girdap**, bir uçtan öbürüne gidip gelen **Sarkaç**, çapraz akan **DNA Sarmalı**, ortadan öne ve arkaya ayrılan **Dalgakıran**, **Ateş Çemberi**, kayan yıldızlı **Yıldızlı Gece**, seviye seviye hızlanan **Tetris Seviyeleri**, **Gelgit**, **Şömine** ve on dakikada sönen **Uykuya Dalış**. **P** işaretliler (**Canlı Nabız**, **Fırtına**, **Bozuk Neon**) yanıp söner: araç park halindeyken kullan.
  - Efekt sekmesinin üstünde ve Preset sekmesinin başında. Aura açıkken çalışır; durdurunca akış yönü ve parlaklık eski haline döner.
  - Güvenlik kuralları (testlerle denetlenir): Flaş efekti ve müzik modları kullanılmaz, saniyede en çok 3 parlama olur, akış yönü en sık 3 saniyede bir değişir (kutu bu ayarı hafızasına yazdığı için), efekt en sık saniyede bir değişir.
- **Müziğe Göre (4, yeni):** telefonun mikrofonu arabadaki müziği dinler; ışık vuruşla atar, müzik coştukça akış hızlanır, sakinleşince yavaşlar, şarkının coşkulu bölümlerinde efekt, renk ve yön değişir. **Ritim Nabzı**, **Bas Dalgası** (bir bölge baslarla, öbürü melodiyle), **Parti** vuruşla yanıp söner (**P**: park halindeyken); **Yolda Müzik** yanıp sönmez, sürüşte kullanılabilir.
  - Efekt sekmesinin en üstünde. İlk dokunuşta tarayıcı mikrofon izni ister. Ses kaydedilmez, hiçbir yere gönderilmez; yalnızca bas, orta ses ve ses düzeyi ölçülür. Sayfa arka plana geçince mikrofon kapanır.
  - Aynı güvenlik kuralları geçerli (testlerle, rastgele ve çok hızlı müzikle de denetlenir): saniyede en çok 3 parlama (165 BPM üstü şarkılarda her iki vuruşta bir), akış yönü en sık 4 saniyede bir, efekt en sık 1,2 saniyede bir değişir.
  - Demo modunda mikrofon yerine 120 BPM'lik sessiz bir örnek ritim kullanılır.
- **Presetler (Aura'ya özel, 64 adet):**
  - **Aura efektleri** (14): yukarıdaki efektler, presetlerin en başında.
  - **Şov** (14): Kurdele Dansı, Yıldız Kayması, Büyük Açılış, Okyanus Turu, Ateş ve Buz, Dört Mevsim, Işık ve Gölge Gezisi, Neon Şehir Gecesi ve **Kafa Güzel** grubu (Psikedelik Kurdele, Kaleydoskop, Solucan Deliği, Asit Yağmuru, Hipnoz, Kozmik Tetris). Kutunun şeritte LED LED akan efektlerini Aura kendi kurgusuyla oynatır: her adımda efekt, renk, hız ve **akış yönü** (ileri, geri, ayna, ters ayna) değişir. Durdurunca akış yönü kutunun kendi ayarına geri döner.
  - **Kutuda kalır** (24): Lüks Kabin, Gece Sürüşü, Doğadan ve Enerji grupları. Kutuya bir kez gider; telefon ya da uygulama kapansa da kutu çalıştırmaya devam eder.
  - **Renk geçişi** (12): tüm şerit aynı renkte, renkler yumuşakça değişir (Gün Batımı Yolculuğu, Kuzey Işıkları, Mum Işığı, Şafak…).
  - Kendi presetini kaydetme ("Şu anki ışığı kaydet"), otomasyon kurallarında preset seçme.
  - Not: kutu telefondan tek tek LED verisi almıyor (LAMP&FRGN'de de yok); LED LED hareketi kutunun kendi efektleri çiziyor.
- **Akış yönü:** Efekt sekmesinden ışığın şeritte hangi uçtan akacağı (ileri / geri / ayna / ters ayna) ve şerit şerit ters akış ayarı (LAMP&FRGN'deki "Işık Akışının Yönü").
- **Renk:** renk çemberi, Tümü / Bölge 1 / Bölge 2, hazır renkler, favoriler. Renk seçince ışıklar "Tek Renk" moduna geçer.
- **Efekt:** kutudaki 26 efektin tamamı. Nefes, Flaş, Ritim ve Kuyruklu Yıldız için renk, Işık ve Gölge için tema seçimi; hız (1–10) ve müzik hassasiyeti (0–7) ayarı.
- **Otomasyon:**
  - Saate veya gün doğumu / gün batımına bağlı kurallar ("sabah %100, akşam %55, gece 23:00'te %20" gibi). Her kural parlaklık, aç/kapa, renk ve efekt ayarlayabilir.
  - 24 saatlik görsel plan, yumuşak geçiş, şehir veya GPS konumu.
  - Işıklar her açıldığında (araç çalıştığında) uygulama kendiliğinden yeniden bağlanır ve saate uygun ayarı uygular.
- **Kutuyla eşzamanlı:** kutunun kendi düğmesiyle yapılan değişiklikler ekrana yansır.
- **Ayarlar:** ekranı açık tutma, demo modu, teşhis kaydı ve güvenli paket konsolu.

## iPhone'da kullanım

iPhone'da Safari ve Chrome web sayfalarının Bluetooth kullanmasına izin vermez. Bu yüzden uygulama ücretsiz **Bluefy – Web BLE Browser** içinde açılır. Android'de Chrome ile doğrudan çalışır.

### 1. Adres

Uygulama GitHub Pages'te yayında: **<https://burakceen.github.io/aura/>**. Adres değişmez ve bilgisayarın açık olmasına gerek yoktur. Bluetooth için sayfanın `https://` adresinden açılması gerekir; bu adres zaten öyle.

Kendi kopyanı yayınlamak istersen: GitHub'da yeni bir depo aç, "Add file → Upload files" ile bu klasörün **içindekileri** yükle, sonra Settings → Pages → Branch: `main` / `root` → Save. Adres `https://KULLANICIADIN.github.io/DEPOADI/` olur.

### 2. Telefonda aç ve eşleştir

1. App Store'dan **Bluefy**'ı indir, adresi aç.
2. **LAMP&FRGN** uygulamasını **tamamen kapat** (uygulama değiştiriciden kaydır). Işıklar aynı anda yalnızca tek uygulamaya bağlanır.
3. Sağ üstteki **Bağlan**'a dokun ve listeden **Pocket Link**'i seç.
4. Adresi Bluefy'da yer imlerine ekle.
5. Sonraki açılışlarda uygulama kutuya kendiliğinden bağlanmayı dener: tarayıcı kutuyu hatırlıyorsa hiç dokunmadan bağlanır, hatırlamıyorsa kutu listesini kendisi açar ya da ekranda herhangi bir yere ilk dokunuşta açar. Listeden **Pocket Link**'i seçmen yeter.

## Otomasyon nasıl çalışır?

Bluefy açıkken ışıklar her açıldığında uygulama bağlanır ve o saate ait kuralı uygular. Uygulama açık kaldıkça kural saatlerinde de ayarlar.

> iPhone'da web uygulamaları arka planda çalışamaz. Zamanlayıcının devreye girmesi için uygulamanın o an ekranda açık olması gerekir (ör. telefon tutucuda, "Ekranı açık tut" açık).

## Sorun giderme

- **Cihaz listede yok:** LAMP&FRGN'i kapat, ardından Ayarlar → "Tüm cihazları göster" ile tekrar dene.
- **"Bu cihaz ışık kutusu değil":** listeden başka bir cihaz seçilmiş; adı **Pocket** ile başlayanı seç.
- **Bağlanıyor ama ışıklar tepki vermiyor:** Ayarlar → Teşhis bölümünü aç. Gönderilen (→) ve gelen (←) paketlerin ekran görüntüsü sorunu çözmek için yeterli.
- **"Bu kutu bu efekti desteklemiyor":** bazı kutu modelleri efektlerin bir kısmını desteklemez (kutu F3 yanıtı verir).
- **Demo modu:** cihaz olmadan arayüzü denemek için Ayarlar → Demo modu.

## Bluetooth protokolü (özet)

- Servis `AE30` (JieLi çip): yazma `AE01` (yanıtsız), bildirim `AE02`. Cihaz adı `Pocket` ile başlar.
- Paket: `2E | tür | uzunluk | veri… | sağlama` — sağlama = `~(tür + uzunluk + veri baytları) & FF`.
- Kutu her pakete tek baytla karşılık verir: `FF` alındı, `F0` sağlama hatası, `F3` desteklenmiyor, `FC` meşgul.

| Paket | Anlamı |
|---|---|
| `2E 81 01 01 7C` | Başlat (bağlandıktan hemen sonra) |
| `2E 90 02 7C ss cs` | Durum sorgusu: `ss` = 00 parlaklık, 01 renk, 02 efekt. Yanıt `2E 7C …` olarak gelir, uygulama `FF` ile karşılık verir |
| `2E 8D 04 00 ff b1 b2 cs` | Açma/kapama + parlaklık. `ff`: `40` açık, `08` iki bölge aynı (00 = ayrı); `b1`, `b2` = 0–100 |
| `2E 8D 08 01 tt r1 g1 b1 r2 g2 b2 cs` | Renk. `tt`: `08` iki bölge aynı, `00` ayrı |
| `2E 8D 05 02 hm mm pp hz cs` | Efekt. `hm` = müzik hassasiyeti×16 + kutunun bildirdiği alt mod; `mm` efekt no; `pp` renk/tema; `hz` hız 1–10 |
| `2E 8D 04 07 d1 d2 d3 cs` | Akış yönü (şerit şerit ters akış). `d1` bitleri: 0 sol ön, 1 sağ ön, 2 sol arka, 3 sağ arka, 4 orta konsol, 5 gösterge; `d2` ses ayarları (olduğu gibi geri gönderilir); `d3` 7–14. kutular. Aura yönleri kutunun kendi ayarı üzerine maske olarak uygular: ileri, geri, ayna, ters ayna, önler ters, arkalar ters, çapraz, ters çapraz |

Efekt numaraları: 0 Tek Renk, 1 Otomatik, 2 Nefes, 3 Flaş, 4 Neşeli Ritim, 5 Yumuşak Ritim, 6 Spor, 7 Sihirli Işıltı, 8 Çok Renkli, 9 Sihirli Renk, 10 Renk Dalgası, 11 Açılış Perdesi, 12 Renk Kaydırma, 13 Kuyruklu Yıldız, 14 Neon Işıklar, 15–18 mevsimler, 19 Müzikle Zıpla, 20 Spektrum Ritmi, 21 Gökkuşağı Ritmi, 50 Disko, 51 Işık ve Gölge, 52 Bulut Akışı, 53 Klasik Tetris.

Ürün yazılımı güncelleme (`D9`), fabrika ayarı (`8D 0E …`) ve eşleme gibi komutlar bilerek eklenmedi; teşhis konsolu bunları engeller.

## Geliştirme

```bash
node serve.js                          # http://localhost:5173
node --test tests/                     # protokol, preset, Aura efekti ve müzik efekti testleri
```

Dosyalar: `index.html`, `css/app.css`, `js/protocol.js` (paketler + efekt kataloğu), `js/fx.js` (Aura efektleri: her an için efekt, hız, yön ve parlaklık), `js/music.js` (müziğe göre efektler: mikrofon, vuruş ve tempo bulma), `js/presets.js` (Aura presetleri + canlı animasyonlar), `js/ble.js` (bağlantı + demo kutusu), `js/automation.js` (güneş saatleri, kurallar), `js/viz.js` (önizleme), `js/discovery.js` (bilinmeyen kutular için keşif), `js/app.js` (arayüz).
