# Ảnh demo trên Supabase Storage

Bucket công khai `product-images` của project `nola2hand`, dùng cho các tin demo
chưa có ảnh. Ảnh tải từ Wikimedia Commons (giấy phép tự do), không phải ảnh
chụp tình trạng thật của món đồ.

| Tin | File | Nguồn | Giấy phép |
|---|---|---|---|
| Laptop Dell XPS 13 i5 8GB | `dell-xps-13.jpg` | [Dell XPS 13 (2018)](https://commons.wikimedia.org/wiki/File:Dell_XPS_13_(2018)_(39441228330).jpg) | CC0 |
| iPhone 13 128GB | `iphone-13.jpg` | [Apple iPhone 13 Pro and 13 Pro Max](https://commons.wikimedia.org/wiki/File:Apple_iPhone_13_Pro_and_13_Pro_Max.jpg) | CC BY-SA 4.0 |
| Tủ lạnh Samsung 300L | `samsung-refrigerator.jpg` | [Samsung Refrigerator RF60J9030WZ](https://commons.wikimedia.org/wiki/File:SAMSUNG_REFRIGERATOR_RF60J9030WZ.jpg) | CC BY-SA 4.0 |
| Sofa da 3 chỗ | `leather-sofa.jpg` | [Leather brown sofa, Oude Pekela (2020)](https://commons.wikimedia.org/wiki/File:Leather_brown_sofa,_Oude_Pekela_(2020)_01.jpg) | CC BY-SA 4.0 |

URL công khai có dạng:

```
https://owhqybaqhunrhmnfltwt.supabase.co/storage/v1/object/public/product-images/<file>
```

Tải lại bằng Supabase CLI:

```bash
supabase storage cp --experimental --project-ref owhqybaqhunrhmnfltwt ./<file> ss:///product-images/<file>
```
