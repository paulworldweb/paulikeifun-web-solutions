// Fictional property catalogue. All specifications, amenities and prices are illustrative.
(function(root){const properties=[
  {
    "id": "garden-court",
    "name": "Garden Court Residence",
    "purpose": "sale",
    "type": "terrace",
    "typeLabel": "Terrace duplex",
    "area": "lekki",
    "areaLabel": "Lekki Phase 1",
    "price": 850000000,
    "beds": 4,
    "baths": 5,
    "areaSqm": 410,
    "description": "A refined four-bedroom terrace with a private garden, fitted kitchen and staff quarters.",
    "details": "A contemporary family residence imagined around generous indoor-outdoor living, with a garden-facing reception, an open-plan dining area and considered finishes.",
    "features": [
      "Four example bedrooms and five bathrooms",
      "Private landscaped courtyard",
      "Fitted kitchen and dining area",
      "Illustrative staff quarters and parking"
    ],
    "photos": [
      {
        "src": "assets/garden-exterior.webp",
        "alt": "Contemporary limestone terrace duplex with a landscaped front garden"
      },
      {
        "src": "assets/garden-interior.webp",
        "alt": "Illustrative garden-facing living room with a fitted kitchen"
      }
    ]
  },
  {
    "id": "harbour-view",
    "name": "Harbour View Suite",
    "purpose": "rent",
    "type": "apartment",
    "typeLabel": "Serviced apartment",
    "area": "ikoyi",
    "areaLabel": "Ikoyi",
    "price": 30000000,
    "beds": 3,
    "baths": 3,
    "areaSqm": 235,
    "description": "A serene waterfront-inspired serviced apartment with pool, gym and concierge concepts.",
    "details": "An upper-floor apartment concept with expansive glazing, a lagoon-inspired outlook and understated interiors, styled for an example premium rental listing.",
    "features": [
      "Three example bedrooms and three bathrooms",
      "Lagoon-inspired outlook and open-plan living",
      "Illustrative pool, gym and concierge amenities",
      "Example managed power arrangement"
    ],
    "photos": [
      {
        "src": "assets/harbour-interior.webp",
        "alt": "Upscale living room with broad windows overlooking a lagoon-inspired waterfront"
      },
      {
        "src": "assets/harbour-pool.webp",
        "alt": "Illustrative waterfront apartment amenity pool deck"
      }
    ]
  },
  {
    "id": "palm-courtyard",
    "name": "Palm Courtyard Residence",
    "purpose": "rent",
    "type": "terrace",
    "typeLabel": "Terrace duplex",
    "area": "ajah",
    "areaLabel": "Ajah",
    "price": 16000000,
    "beds": 4,
    "baths": 4,
    "areaSqm": 315,
    "description": "A comfortable modern family terrace with a palm-lined courtyard and generous living spaces.",
    "details": "A two-storey rental concept in a quieter residential setting, featuring a practical family layout and a contemporary interior with space for day-to-day living.",
    "features": [
      "Four example bedrooms and four bathrooms",
      "Private courtyard and driveway concept",
      "Modern family reception and fitted kitchen",
      "Illustrative gated residential access"
    ],
    "photos": [
      {
        "src": "assets/palm-exterior.webp",
        "alt": "Cream contemporary terrace duplex with palms and a private driveway"
      },
      {
        "src": "assets/palm-interior.webp",
        "alt": "Bright contemporary family living room and open-plan kitchen"
      }
    ]
  },
  {
    "id": "meridian",
    "name": "The Meridian Apartment",
    "purpose": "sale",
    "type": "apartment",
    "typeLabel": "Serviced apartment",
    "area": "lekki",
    "areaLabel": "Lekki Phase 1",
    "price": 380000000,
    "beds": 2,
    "baths": 2,
    "areaSqm": 155,
    "description": "An elegant two-bedroom apartment concept with generous natural light and a contemporary layout.",
    "details": "A residential building and apartment concept with refined limestone tones, a landscaped approach and a bright, carefully arranged living and dining space.",
    "features": [
      "Two example bedrooms and two bathrooms",
      "Illustrative glass balcony and modern reception",
      "Contemporary apartment finishes",
      "Example managed building and parking amenities"
    ],
    "photos": [
      {
        "src": "assets/meridian-exterior.webp",
        "alt": "Modern mid-rise residential apartment building with glass balconies"
      },
      {
        "src": "assets/meridian-interior.webp",
        "alt": "Stylish neutral apartment living and dining room"
      }
    ]
  },
  {
    "id": "cedar-grove",
    "name": "Cedar Grove Plot",
    "purpose": "sale",
    "type": "land",
    "typeLabel": "Development plot",
    "area": "ajah",
    "areaLabel": "Ajah",
    "price": 145000000,
    "beds": null,
    "baths": null,
    "areaSqm": 600,
    "description": "A sample 600 m² residential land listing in a quiet, leafy suburban setting.",
    "details": "A fictional level grassy land parcel concept with an illustrative road approach and surrounding neighbourhood. Plot size, ownership, use and boundaries have not been verified because the listing is invented.",
    "features": [
      "Illustrative site area of 600 m²",
      "Concept residential neighbourhood setting",
      "Example perimeter and access approach",
      "No survey, title or actual availability represented"
    ],
    "photos": [
      {
        "src": "assets/cedar-plot.webp",
        "alt": "Example grassy vacant plot in a suburban setting"
      },
      {
        "src": "assets/cedar-angle.webp",
        "alt": "Second illustrative angle showing the grassy land and street approach"
      }
    ]
  },
  {
    "id": "urban-grove",
    "name": "Urban Grove Development Site",
    "purpose": "sale",
    "type": "land",
    "typeLabel": "Development plot",
    "area": "lekki",
    "areaLabel": "Lekki Phase 1",
    "price": 290000000,
    "beds": null,
    "baths": null,
    "areaSqm": 1000,
    "description": "An illustrative 1,000 m² cleared land concept in an urban residential district.",
    "details": "A fictional undeveloped site concept with a cleared ground surface and an urban residential backdrop. All specifications and boundaries are sample information only, not facts about a real parcel.",
    "features": [
      "Illustrative site area of 1,000 m²",
      "Example cleared land setting",
      "Illustrative urban approach and surrounding development",
      "No actual valuation, title or planning permission represented"
    ],
    "photos": [
      {
        "src": "assets/urban-plot.webp",
        "alt": "Illustrative cleared sandy land parcel with urban buildings in the distance"
      },
      {
        "src": "assets/urban-angle.webp",
        "alt": "Second illustrative angle of a cleared development lot"
      }
    ]
  }
];if(typeof module==="object"&&module.exports)module.exports=properties;else root.TerraCatalog=properties;})(globalThis);
