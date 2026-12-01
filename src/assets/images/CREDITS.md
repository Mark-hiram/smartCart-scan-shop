# Image Assets & Credits

Smart Cart portals and banners render high-resolution photographic backdrops stored locally in `src/assets/images/` (with automatic contrast scrims and optional responsive `.webp` user overrides in `src/assets/images/photos/`).

## Bundled Portal Photographs (`src/assets/images/`)

| Portal | Variant | Bundled File | Description |
| :--- | :--- | :--- | :--- |
| Shopper (`/login`, Welcome, Goodbye, Shopper Workspace) | Backdrop | `src/assets/images/shopper_backdrop_1796153339453.jpg` | Modern East African supermarket fresh produce section |
| Shopper (Store hero banner, Rewards, Legal pages) | Banner | `src/assets/images/shopper_banner_1796153339577.jpg` | Fresh groceries, sourdough & organic produce tabletop |
| Store Owner & Staff (`/store/login`, `/staff/login`, Dashboards) | Backdrop | `src/assets/images/supermarket_backdrop_1796153340858.jpg` | Bright stocked supermarket aisles |
| Store Owner & Staff (Dashboards & login banners) | Banner | `src/assets/images/supermarket_banner_1796153341815.jpg` | Retail store shelving & timber checkout counter |
| Admin (`/admin/login`, `/admin/dashboard`) | Backdrop | `src/assets/images/admin_backdrop_1796153341707.jpg` | Twilight architectural retail operations workspace |
| Admin (Login & admin header banner) | Banner | `src/assets/images/admin_banner_1796153342483.jpg` | Dark brushed slate & smoked glass architectural panel |

## Optional User Overrides (`src/assets/images/photos/`)

If you want to supply your own custom responsive `.webp` photographs (`800w` mobile and `1600w` desktop), place them in `src/assets/images/photos/` using:
- `shopper-bg-800.webp`, `shopper-bg-1600.webp`
- `shopper-banner-800.webp`, `shopper-banner-1600.webp`
- `supermarket-bg-800.webp`, `supermarket-bg-1600.webp`
- `supermarket-banner-800.webp`, `supermarket-banner-1600.webp`
- `admin-bg-800.webp`, `admin-bg-1600.webp`
- `admin-banner-800.webp`, `admin-banner-1600.webp`

## Merchandise Reward Artwork

| File | Usage | Source | Licence |
| :--- | :--- | :--- | :--- |
| `public/images/rewards/smartcart-tshirt.svg` | Smart Cart T-shirt reward preview | Proprietary UI asset | Proprietary to this app |
| `public/images/rewards/smartcart-hoodie.svg` | Smart Cart Hoodie reward preview | Proprietary UI asset | Proprietary to this app |
| `public/images/rewards/smartcart-cap.svg` | Smart Cart Cap reward preview | Proprietary UI asset | Proprietary to this app |
