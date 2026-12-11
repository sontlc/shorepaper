# Shorepaper

Hình nền động cho macOS và Windows, vẽ theo vị trí icon trên desktop: 18 chủ đề Beach, Meadow (của Deskland), Snowfield, Dunes, Starlight, Neon City, Circuit, Zen Garden, Magma, Pixel Quest, Rice Terraces, Topo, Deep Sea, Spring, Summer, Autumn, Winter, Seaside (tự thiết kế); có thể tự đổi chủ đề theo thời gian.

Shorepaper là bản chuyển sang Mac, làm riêng từ [Deskland Preview v0.1.3](https://github.com/BLEZZ0102/Deskland/releases/tag/v0.1.3) (GPL-3.0). Đây không phải bản chính thức của Deskland. Các trang chủ đề trong `web/` lấy nguyên từ thư mục `prototype/` của dự án gốc; commit nguồn ghi ở `UPSTREAM_COMMIT`. Trang cài đặt chỉ còn tiếng Anh (bỏ tiếng Trung), chữ nói tới Windows đổi sang Mac. Phần host Windows (C# + WebView2) được thay bằng Electron trong `src/`. Tên và biểu tượng là của riêng bản này, theo `TRADEMARKS.md` của dự án gốc.

## Chủ đề tự thiết kế

`web/snowfield.html`, `web/dunes.html`, `web/starlight.html`, `web/neoncity.html`, `web/circuit.html` dùng khung chung `web/mine/common.js`: trường quanh icon (tổng Gauss theo khoảng cách tới icon), lớp tĩnh vẽ lại khi icon/thông số đổi (chuyển mờ 0,9 giây), phần chuyển động vẽ mỗi khung ~30 hình/giây. Ảnh nhỏ: `electron build/make-thumbs.js`. Các chủ đề có ổ khoá (bản trả phí của Deskland, không có mã nguồn) được ẩn khỏi trang cài đặt.

## Theo giờ trong ngày

Menu thanh trạng thái → "Theo giờ trong ngày": (1) chỉnh màu hình nền theo đồng hồ thật, từ bình minh, sáng, trưa, hoàng hôn tới đêm, chuyển mượt mỗi 30 giây bằng một lớp màu nhân phủ lên; (2) thêm tự đổi cảnh: sáng và trưa theo mùa của tháng hiện tại (Spring, Summer, Autumn, Winter), chiều là Seaside, tối là Neon City, đêm là Starlight (mùa đông là Snowfield). Khi chọn (2) thì "Tự đổi chủ đề" theo phút tạm không chạy. Lưu ở `tod` trong settings.json.

## Cách chạy

- Cửa sổ hình nền ở tầng desktop: dưới icon Finder, trên hình nền gốc của macOS. Mỗi màn hình một cửa sổ; icon trên màn hình nào thì đất liền vẽ ở màn hình đó.
- Vị trí icon được đọc từ Finder mỗi 1,5 giây. Lần đầu macOS sẽ hỏi quyền Tự động hoá (Finder). Không cho phép thì hình nền vẫn chạy, nhưng chỉ có biển.
- Tự tạm dừng khi khoá màn hình hoặc máy ngủ; tạm dừng bằng tay ở menu trên thanh trạng thái.
- Cài đặt lưu ở `~/Library/Application Support/Shorepaper/settings.json`, nhật ký ở `host.log` cùng thư mục.
- Ảnh và video chia sẻ lưu ở `~/Pictures/Shorepaper`.

## Windows

`src/win-desktop.js` chuyển từ `host/DesktopHost.cs` của Deskland: gắn cửa sổ vào Progman (Windows 11 24H2 trở đi, ngay dưới lớp icon) hoặc WorkerW (bản cũ hơn), đọc vị trí icon từ ListView của Explorer, tạm dừng màn hình bị cửa sổ toàn màn hình hoặc phóng to che kín. Gọi Win32 qua koffi; bản native của koffi cho Windows x64 đi kèm ở `vendor/koffi-win32-x64` (MIT) và được giải nén khỏi asar khi đóng gói.

## Build

```bash
npm install
npm run icon    # vẽ lại biểu tượng (không bắt buộc)
npm run dist      # dist/Shorepaper-<version>-arm64.dmg và -x64.dmg
npm run dist:win  # dist/Shorepaper Setup <version>.exe (Windows x64)
```
