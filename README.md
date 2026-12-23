# Solar System Made With Love

> Sevgi ile yapıldı, anılarla çevrelendi.

Tarayıcıda açılan, üç boyutlu küçük bir evren. Dünya'da her ülke, kendi dilinde "Seni Seviyorum" yazan kelimelerden oluşur. Türkiye'nin illerine ve gezegenlerde saklı nesnelere not ve fotoğraf bırakılır; böylece herkes bu evreni kendi anılarıyla doldurabilir.

**[Canlı sürümü aç](https://ozdemirrahmi.github.io/solar-system-made-with-love/)** (şifre alanına ne yazarsanız yazın açılır)

![Kelimelerden oluşan Dünya, yanında Güneş ve Ay](docs/globe.jpg)

## Neler var?

- **Dünya:** Ülkelerin kelimeleri bayraklarının renklerindedir. Ülkenin üzerine gelince adı, ifadesi ve Türkçe okunuşu görünür.
- **Güneş sistemi:** Güneş, Ay ve yedi gezegen. Birine tıklayınca yanına gidilir, bilgileri yanda yazar.
- **Türkiye haritası:** Türkiye'ye tıklayınca 81 il açılır; her ile not ve fotoğraf eklenir.
- **Saklı nesneler:** Ay'da ve her gezegende bir nesne saklıdır. Bulunca içine not ve fotoğraf konur.
- **Şifreli açılış:** Evren, doğru şifre girilince açılır.

Telefon, tablet ve bilgisayarda çalışır; ziyaretçinin bir şey kurması gerekmez.

| | Bilgisayar | Telefon, tablet |
|---|---|---|
| Dünya'yı veya gezegeni döndür | Sol tuşla sürükle | Üzerinde tek parmak |
| Etrafa bak | Sağ tuşla sürükle | Yanında, gökyüzünde tek parmak |
| Yakınlaş | Tekerlek | İki parmak |
| Seç, git | Tıkla | Dokun |

## Kendi evrenini kur

[Node.js](https://nodejs.org) 20.19 veya üstü gerekir.

```bash
git clone https://github.com/ozdemirrahmi/solar-system-made-with-love.git
cd solar-system-made-with-love
npm install
npm run dev
```

Sonra http://localhost:5173 adresini açın. Değiştirmek isteyecekleriniz:

| Ne | Nerede |
|---|---|
| Başlık, açılış sözü ve düğme yazıları | `src/strings.js` (sekme başlığı `index.html` içinde de) |
| Saklı nesneler (ad, şekil, yer) | `src/items.js` |
| Renkler, başlangıç bakışı, süreler | `src/config.js` |
| Ülkelerin ifadeleri ve okunuşları | `data/love.json`, `data/readings.json` |
| Açılış şifresi | `npm run set-password` |

İfadeler değişince yazı tiplerini yeniden üretin: önce bir kez `npx playwright install chromium`, sonra `npm run prepare-data`.

## Yayınla

### Not ve fotoğraflarla: Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ozdemirrahmi/solar-system-made-with-love)

1. Düğmeye basıp Cloudflare hesabınızla girin. Depo sizin GitHub hesabınıza kopyalanır, veri tabanı oluşturulur.
2. İki şifre belirleyin: `EDIT_PASSWORD` görür ve düzenler, `VIEW_PASSWORD` yalnız görür.
3. Verilen adresi açıp şifrelerden biriyle girin.

Kendi kopyanızı bilgisayarınızdan yayınlamak için:

```bash
npx wrangler@4 login
npm run deploy
npx wrangler@4 secret put EDIT_PASSWORD
npx wrangler@4 secret put VIEW_PASSWORD
```

Şifreleri sonradan aynı `secret put` komutuyla değiştirebilirsiniz; notlar silinmez. Başka bir veri tabanı kullanmak için yalnız `server/store.js`, başka bir sunucu için `server/cloudflare.js` değişir.

### Yalnız evren: GitHub Pages

Deponun Settings → Pages bölümünde kaynağı **GitHub Actions** yapın; `main` dalına her gönderimde site yayınlanır. Başka bir yerde yayınlamak için `npm run build` çalıştırıp `dist/` klasörünü yükleyin. Veri tabanı olmadığı için not ve fotoğraf eklenemez, geri kalan her şey çalışır.

## Gizlilik

- Notlar ve fotoğraflar depoya girmez; veri tabanında durur ve yalnız şifreyle girenlere gönderilir. Orada ayrıca şifrelenmezler: Cloudflare hesabınıza girebilen kişi onları okuyabilir.
- Fotoğraflar gönderilmeden önce küçültülür, çekildiği yer gibi dosya bilgileri silinir.
- Sitenin kendi dosyaları şifre bilinmeden de indirilebilir. Özel sözlerinizi koda değil, notlara yazın.
- Veri tabanı yokken açılış şifresi yalnız bir kapıdır. Başka yerde kullanmadığınız, birkaç kelimelik bir şifre seçin.

---

Three.js ve Vite ile yapıldı. Kullanılan veri, yazı tipi ve kütüphanelerin lisansları: [LICENSES.md](LICENSES.md). Sınırlar Natural Earth verisinden olduğu gibi alınmıştır; proje egemenlik iddiası taşımaz.
