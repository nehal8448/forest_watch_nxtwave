# ForestWatch - Implementation Guide
## Forest Change Detection System

---

## OVERVIEW

ForestWatch is a web application that lets users select any area on Earth and 
detect afforestation (tree planting) or deforestation (tree removal) over time 
using satellite imagery and machine learning.

**What users can do:**
1. Draw a polygon on a map (1km² to 100km²)
2. Pick a start date and end date
3. Click "Analyze"
4. See results in 2-5 minutes:
   - Hectares of forest lost or gained
   - Before/after comparison map
   - Confidence score
   - Downloadable report

---

## SYSTEM ARCHITECTURE

```
┌─────────────────┐     ┌─────────────────┐      ┌─────────────────┐
│   FRONTEND      │────▶│    BACKEND      │────▶│  GOOGLE EARTH   │
│  (React + Map)  │◀────│  (FastAPI + ML) │◀────│    ENGINE       │
└─────────────────┘     └─────────────────┘      └─────────────────┘
        │                       │
        ▼                       ▼
┌─────────────────┐     ┌─────────────────┐
│  PostgreSQL     │     │   Redis Queue   │
│  + PostGIS      │     │   (Celery)      │
└─────────────────┘     └─────────────────┘
```

---

## TECHNOLOGY STACK

| Component | Technology | Why |
|-----------|-----------|-----|
| Frontend | React + Leaflet | Interactive maps, drawing tools |
| Backend | FastAPI (Python) | Fast, async, great for ML integration |
| Database | PostgreSQL + PostGIS | Spatial queries for polygons |
| Job Queue | Celery + Redis | Async processing of satellite imagery |
| Satellite Data | Google Earth Engine | Free, petabytes of imagery, cloud processing |
| ML | Python + scikit-learn | Random Forest for classification |
| Storage | AWS S3 / GCS | Store results and cached imagery |

---

## CORE FEATURES

### 1. Area Selection
- Interactive map with satellite base layer
- Polygon drawing tool (freehand or rectangle)
- Area calculation in real-time (km²)
- Validation: 1km² minimum, 100km² maximum

### 2. Time Range Selection
- Date picker for start and end dates
- Validation: minimum 1 year apart, maximum 10 years
- Seasonal guidance: "Compare same months for best results"

### 3. Analysis Processing
- Submit job to queue
- Progress bar showing status
- Typical processing: 2-5 minutes

### 4. Results Dashboard
- **Map View**: Before/after slider or split screen
  - Green overlay = afforestation (new trees)
  - Red overlay = deforestation (trees removed)
  - Opacity = confidence level
- **Statistics Panel**:
  - Total area analyzed
  - Forest cover at start (hectares)
  - Forest cover at end (hectares)
  - Net change (hectares and %)
  - Confidence score (0-100%)
- **Timeline Chart**: Forest cover trend over time
- **Hotspots**: List of top 10 change areas with coordinates

### 5. Export & Share
- Download: GeoJSON, GeoTIFF, CSV, PDF report
- Share: Link to analysis (public or private)
- Embed: Iframe code for websites

---

## ML PIPELINE DETAILS

### Approach 1: NDVI Change Detection (MVP)

**What is NDVI?**
NDVI = (Near-Infrared - Red) / (Near-Infrared + Red)
- Healthy forest: NDVI > 0.6
- Sparse vegetation: NDVI 0.3-0.6
- Bare soil/water: NDVI < 0.3

**Algorithm:**
```python
def detect_forest_change(image_start, image_end):
    # Step 1: Calculate NDVI for both images
    ndvi_start = (image_start.nir - image_start.red) / (image_start.nir + image_start.red)
    ndvi_end = (image_end.nir - image_end.red) / (image_end.nir + image_end.red)

    # Step 2: Calculate difference
    ndvi_diff = ndvi_end - ndvi_start

    # Step 3: Classify changes
    # NDVI_diff > 0.15 AND ndvi_end > 0.5 = Afforestation
    # NDVI_diff < -0.15 AND ndvi_start > 0.5 = Deforestation
    # Otherwise = No significant change

    # Step 4: Filter noise (minimum mapping unit)
    # Remove patches smaller than 0.5 hectares

    return change_map, statistics
```

**Pros:** Simple, fast, interpretable, works with free data
**Cons:** Can confuse seasonal changes, affected by clouds

### Approach 2: Random Forest Classification (V2)

**Features used:**
- Spectral bands: Red, Green, Blue, NIR, SWIR1, SWIR2
- Vegetation indices: NDVI, EVI, NDWI, SAVI
- Texture: GLCM contrast, homogeneity
- Topography: Elevation, slope (from SRTM)
- Temporal: Mean, std, trend over 12 months

**Training data:**
- Positive samples: Known forest areas (from Global Forest Watch)
- Negative samples: Urban, agriculture, water, bare soil
- 10,000+ labeled pixels per biome

**Output:**
- Forest probability map (0-1) for each time period
- Change = Forest(2020) > 0.7 AND Forest(2026) < 0.3 = Deforestation

### Approach 3: Deep Learning (V3)

**Siamese Neural Network:**
```
Input A (2020 image) ──▶ CNN Encoder ──▶ Embedding A
                                              │
Input B (2026 image) ──▶ CNN Encoder ──▶ Embedding B  (same weights)
                                              │
                                         Difference Layer
                                              │
                                         Classifier (Change / No Change)
```

**Architecture:** ResNet-50 or U-Net backbone, shared weights
**Training:** Contrastive loss on labeled change pairs
**Advantage:** Detects subtle changes, robust to noise

---

## GOOGLE EARTH ENGINE INTEGRATION

### Why GEE?
- Hosts entire Landsat + Sentinel archive (petabytes)
- Cloud processing - no downloading imagery
- Free for research/non-profit
- Python API available

### Sample Code:
```python
import ee
ee.Initialize()

def get_forest_change(polygon_geojson, start_date, end_date):
    # Convert GeoJSON to Earth Engine geometry
    geometry = ee.Geometry.Polygon(polygon_geojson['coordinates'])

    # Get Landsat imagery for start period
    collection_start = (ee.ImageCollection('LANDSAT/LC08/C02/T1_L2')
        .filterBounds(geometry)
        .filterDate(start_date, start_date_plus_3_months)
        .filter(ee.Filter.lt('CLOUD_COVER', 20))
        .median())

    # Get Landsat imagery for end period
    collection_end = (ee.ImageCollection('LANDSAT/LC08/C02/T1_L2')
        .filterBounds(geometry)
        .filterDate(end_date, end_date_plus_3_months)
        .filter(ee.Filter.lt('CLOUD_COVER', 20))
        .median())

    # Calculate NDVI for both
    ndvi_start = collection_start.normalizedDifference(['B5', 'B4'])
    ndvi_end = collection_end.normalizedDifference(['B5', 'B4'])

    # Calculate difference
    ndvi_diff = ndvi_end.subtract(ndvi_start)

    # Classify changes
    afforestation = ndvi_diff.gt(0.15).And(ndvi_end.gt(0.5))
    deforestation = ndvi_diff.lt(-0.15).And(ndvi_start.gt(0.5))

    # Calculate area
    area_afforestation = afforestation.multiply(ee.Image.pixelArea()).reduceRegion(
        reducer=ee.Reducer.sum(),
        geometry=geometry,
        scale=30,
        maxPixels=1e9
    )

    area_deforestation = deforestation.multiply(ee.Image.pixelArea()).reduceRegion(
        reducer=ee.Reducer.sum(),
        geometry=geometry,
        scale=30,
        maxPixels=1e9
    )

    return {
        'afforestation_hectares': area_afforestation.getInfo() / 10000,
        'deforestation_hectares': area_deforestation.getInfo() / 10000,
        'change_map_url': get_thumbnail_url(ndvi_diff, geometry)
    }
```

---

## API SPECIFICATION

### POST /api/analyze
Submit a new analysis job.

**Request:**
```json
{
  "polygon": {
    "type": "Polygon",
    "coordinates": [[[-60.1, -3.2], [-60.0, -3.2], [-60.0, -3.1], [-60.1, -3.1], [-60.1, -3.2]]]
  },
  "start_date": "2020-01-01",
  "end_date": "2026-01-01",
  "resolution": "30m",
  "email": "user@example.com"
}
```

**Response:**
```json
{
  "job_id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "queued",
  "estimated_time_seconds": 180,
  "position_in_queue": 3
}
```

### GET /api/analyze/{job_id}
Get analysis results.

**Response (completed):**
```json
{
  "job_id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "completed",
  "area_km2": 50.0,
  "start_date": "2020-01-01",
  "end_date": "2026-01-01",
  "forest_cover_start_ha": 42000,
  "forest_cover_end_ha": 38500,
  "net_change_ha": -3500,
  "net_change_percent": -8.3,
  "afforestation_ha": 150,
  "deforestation_ha": 3650,
  "confidence_score": 0.87,
  "visualization_url": "https://storage.forestwatch.com/results/550e84.../change_map.png",
  "timeline_data": [
    {"date": "2020-01", "forest_cover_ha": 42000},
    {"date": "2021-01", "forest_cover_ha": 41500},
    {"date": "2022-01", "forest_cover_ha": 40800},
    {"date": "2023-01", "forest_cover_ha": 40200},
    {"date": "2024-01", "forest_cover_ha": 39600},
    {"date": "2025-01", "forest_cover_ha": 39000},
    {"date": "2026-01", "forest_cover_ha": 38500}
  ],
  "deforestation_hotspots": [
    {
      "area_ha": 450,
      "confidence": 0.92,
      "centroid": [-60.05, -3.15],
      "polygon": {...}
    }
  ],
  "afforestation_areas": [
    {
      "area_ha": 50,
      "confidence": 0.78,
      "centroid": [-60.08, -3.18],
      "polygon": {...}
    }
  ],
  "processing_time_seconds": 145,
  "created_at": "2026-07-18T10:00:00Z"
}
```

### GET /api/export/{job_id}?format=pdf
Export results.

**Formats:** pdf, csv, geotiff, geojson, shapefile

---

## FRONTEND WIREFRAME

```
┌─────────────────────────────────────────────────────────────┐
│  ForestWatch                                    [Login] [?] │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌─────────────────────────────────────────────────────┐    │
│  │                                                     │    │
│  │              INTERACTIVE MAP                        │    │
│  │         (Satellite imagery base layer)              │    │
│  │                                                     │    │
│  │    [Draw Polygon]  [Rectangle]  [Clear]             │    │
│  │                                                     │    │
│  │    Selected Area: 47.3 km²                          │    │
│  │                                                     │    │
│  └─────────────────────────────────────────────────────┘    │
│                                                             │
│  Start Date: [2020-01-01]  End Date: [2026-01-01]           │
│                                                             │
│  Resolution: (•) 30m (Landsat)  ( ) 10m (Sentinel-2)        │
│                                                             │
│  [        Analyze Forest Changes        ]                   │
│                                                             │
│  Tip: Compare the same month across years for best results  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### Results Dashboard:
```
┌─────────────────────────────────────────────────────────────┐
│  Analysis Results - Job #550e84...            [Export ▼]    │
├─────────────────────────────────────────────────────────────┤
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐         │
│  │  -3,500 ha   │ │   -8.3%      │ │   87% conf   │         │
│  │  Net Loss    │ │  Change      │ │  Confidence  │         │
│  └──────────────┘ └──────────────┘ └──────────────┘         │
│                                                             │
│  ┌───────────────────────┐  ┌─────────────────────────────┐ │
│  │  BEFORE / AFTER       │  │  Forest Cover Over Time     │ │
│  │ [Sat 2020]↔[Sat 2026] │  │  📈 Line chart              | |
│  │                       │  │  (monthly data points)      |  |
│  │  🟢 Green = Gain     │  │                              │ │
│  │  🔴 Red = Loss       │  │                              │ │
│  └───────────────────────┘  └──────────────────────────────┘ |
│                                                            |  
│  ┌─────────────────────────────────────────────────────┐   │
│  │  Deforestation Hotspots (Top 10)                    │   │
│  │  #1  450 ha  [View on map]  [92% confidence]        │   │
│  │  #2  320 ha  [View on map]  [89% confidence]        │   │
│  │  #3  280 ha  [View on map]  [85% confidence]        │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                            │
│  Methodology: NDVI change detection using Landsat 8 imagery│
│  Cloud cover filtered. Seasonal comparison (Jan vs Jan).   │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

---

## DEVELOPMENT ROADMAP

### Phase 1: MVP (Weeks 1-8)
**Goal:** Working prototype with basic NDVI change detection

**Week 1-2: Setup**
- [ ] Set up React project with Leaflet map
- [ ] Set up FastAPI backend
- [ ] Set up PostgreSQL + PostGIS
- [ ] Set up Google Earth Engine account
- [ ] Set up Celery + Redis

**Week 3-4: Core Features**
- [ ] Map with polygon drawing
- [ ] Date picker
- [ ] Submit analysis job API
- [ ] GEE integration for NDVI calculation
- [ ] Basic change detection logic

**Week 5-6: Results**
- [ ] Job status tracking
- [ ] Results dashboard with map overlay
- [ ] Statistics calculation
- [ ] Before/after comparison

**Week 7-8: Polish**
- [ ] User authentication
- [ ] Export to CSV/GeoJSON
- [ ] Error handling
- [ ] Basic styling
- [ ] Deploy to cloud (Vercel + Railway/Fly.io)

### Phase 2: Enhanced (Months 3-4)
- [ ] Sentinel-2 support (10m resolution)
- [ ] Random Forest classification
- [ ] Cloud-free composite generation
- [ ] Timeline chart (multiple time points)
- [ ] PDF report generation
- [ ] User accounts and saved analyses
- [ ] Email notifications

### Phase 3: Advanced (Months 5-6)
- [ ] Deep learning change detection
- [ ] Real-time monitoring (automated alerts)
- [ ] Mobile-responsive design
- [ ] API for third-party integrations
- [ ] Carbon stock estimation
- [ ] Bilingual support

---

## COST ESTIMATES

### Development (One-time)
| Role | Duration | Cost |
|------|----------|------|
| Frontend Developer | 2 months | $16,000 |
| Backend Developer | 2 months | $16,000 |
| ML Engineer | 1 month | $10,000 |
| UI/UX Designer | 2 weeks | $3,000 |
| **Total** | | **$45,000** |

### Infrastructure (Monthly)
| Service | Cost |
|---------|------|
| Google Earth Engine | Free (non-profit) or $500 (commercial) |
| Cloud Server (2 vCPU, 4GB) | $50 |
| PostgreSQL (managed) | $30 |
| Redis (managed) | $20 |
| Cloud Storage (100GB) | $5 |
| Domain + SSL | $15 |
| **Total** | **$120-$620/month** |

---

## CHALLENGES & SOLUTIONS

### Challenge 1: Cloud Cover
**Problem:** Tropical forests (where most deforestation happens) are often cloudy.
**Solutions:**
- Use QA bands to mask clouds
- Create median composites from multiple images
- Use Sentinel-1 SAR (penetrates clouds)
- Let users pick "best available" date within a window

### Challenge 2: Seasonal Changes
**Problem:** NDVI changes naturally with seasons.
**Solutions:**
- Compare same month across years (e.g., July 2020 vs July 2026)
- Show warning if dates are <12 months apart
- Use phenological normalization

### Challenge 3: Small-Scale Changes
**Problem:** Selective logging below pixel resolution.
**Solutions:**
- Use 10m Sentinel-2 instead of 30m Landsat
- Set minimum mapping unit (0.5 ha)
- Use object-based image analysis

### Challenge 4: Processing Time
**Problem:** Large areas take long to process.
**Solutions:**
- Async processing with Celery
- Show progress bar
- Cache results for same areas
- Limit free tier to 10km²

---

## MONETIZATION STRATEGY

| Tier | Price | Features |
|------|-------|----------|
| **Free** | $0 | 3 analyses/month, max 10km², 30m resolution, basic stats |
| **Pro** | $49/month | Unlimited analyses, max 100km², 10m resolution, PDF reports |
| **Enterprise** | $499/month | Unlimited area, API access, real-time alerts, custom models |
| **Pay-per-use** | $5/km² | One-time analysis, no subscription |

---

## USE CASES

1. **Conservation NGOs** - Monitor protected areas for illegal logging
2. **Government Agencies** - Enforce forest protection laws
3. **Carbon Credit Developers** - Verify afforestation projects
4. **Journalists** - Investigate environmental crimes
5. **Researchers** - Study land use change patterns
6. **Insurance Companies** - Assess wildfire and flood risk
7. **Commodity Companies** - Verify deforestation-free supply chains

---

## NEXT STEPS

1. **Set up Google Earth Engine account** (free)
2. **Build the map interface** with polygon drawing
3. **Implement NDVI change detection** for a test area
4. **Create the results dashboard** with basic stats
5. **Add user authentication** and job queue
6. **Deploy and test** with real users

**Estimated MVP timeline: 8 weeks**
**Estimated MVP cost: $45,000**

