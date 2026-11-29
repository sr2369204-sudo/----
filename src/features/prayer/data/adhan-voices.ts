/**
 * Adhan voices that are downloaded the first time they are chosen (about 0.1 to 0.5 MB each).
 * Source: archive.org item "Athan_Mawsoa_mp3" (no licence stated; used at the user's own risk,
 * like the bundled Alafasy recording). Nothing is re-hosted: the app fetches each file directly.
 * `phraseStarts` is empty where the automatic timing check did not match the usual 12 phrases;
 * those voices play without the changing phrase text.
 * Adding a voice here ships by OTA, with no new APK.
 */
export type DownloadableVoice = {
  id: string;
  name: string;
  url: string;
  bytes: number;
  phraseStarts: number[];
};

export const DOWNLOADABLE_VOICES: DownloadableVoice[] = [
  {
    "id": "v01",
    "name": "الكويت",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/001.mp3",
    "bytes": 286848,
    "phraseStarts": [
      1.9,
      14.1,
      26.0,
      35.9,
      51.2,
      61.9,
      77.1,
      89.6,
      103.8,
      116.1,
      129.5,
      142.3
    ]
  },
  {
    "id": "v04",
    "name": "بروني دار السلام (١)",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/004.mp3",
    "bytes": 413824,
    "phraseStarts": [
      0.0,
      17.5,
      35.6,
      50.7,
      73.2,
      90.7,
      112.6,
      127.3,
      149.0,
      162.6,
      183.6,
      193.7
    ]
  },
  {
    "id": "v05",
    "name": "بروني دار السلام (٢)",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/005.mp3",
    "bytes": 376960,
    "phraseStarts": [
      8.9,
      26.2,
      41.4,
      61.8,
      77.5,
      96.5,
      111.0,
      130.6,
      145.3,
      165.4,
      173.6,
      188.3
    ]
  },
  {
    "id": "v06",
    "name": "تركيا (١)",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/006.mp3",
    "bytes": 358528,
    "phraseStarts": []
  },
  {
    "id": "v07",
    "name": "تركيا (٢)",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/007.mp3",
    "bytes": 96384,
    "phraseStarts": []
  },
  {
    "id": "v09",
    "name": "مكة المكرمة (٢)",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/009.mp3",
    "bytes": 405632,
    "phraseStarts": [
      15.4,
      30.7,
      47.1,
      68.5,
      85.7,
      106.1,
      122.8,
      143.9,
      160.3,
      180.8,
      190.3,
      202.5
    ]
  },
  {
    "id": "v10",
    "name": "الملا، مكة المكرمة",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/010.mp3",
    "bytes": 352384,
    "phraseStarts": []
  },
  {
    "id": "v11",
    "name": "دبي",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/011.mp3",
    "bytes": 473216,
    "phraseStarts": []
  },
  {
    "id": "v12",
    "name": "عجمان",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/012.mp3",
    "bytes": 280704,
    "phraseStarts": [
      4.9,
      14.3,
      25.2,
      35.4,
      50.3,
      65.6,
      77.4,
      92.6,
      103.0,
      118.2,
      128.2,
      139.8
    ]
  },
  {
    "id": "v13",
    "name": "المدينة المنورة",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/013.mp3",
    "bytes": 473216,
    "phraseStarts": []
  },
  {
    "id": "v16",
    "name": "القدس",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/016.mp3",
    "bytes": 364672,
    "phraseStarts": [
      16.8,
      34.9,
      48.3,
      64.8,
      79.1,
      95.8,
      106.9,
      132.0,
      142.9,
      162.7,
      173.5,
      182.2
    ]
  },
  {
    "id": "v17",
    "name": "حسين إيرك",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/017.mp3",
    "bytes": 223360,
    "phraseStarts": []
  },
  {
    "id": "v20",
    "name": "سوريا",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/020.mp3",
    "bytes": 444544,
    "phraseStarts": []
  },
  {
    "id": "v23",
    "name": "القاهرة، أبو العنين شعيشع",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/023.mp3",
    "bytes": 473216,
    "phraseStarts": []
  },
  {
    "id": "v24",
    "name": "القاهرة، أحمد نعينع",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/024.mp3",
    "bytes": 422016,
    "phraseStarts": []
  },
  {
    "id": "v25",
    "name": "القاهرة، عبد الباسط عبد الصمد",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/025.mp3",
    "bytes": 403584,
    "phraseStarts": []
  },
  {
    "id": "v26",
    "name": "القاهرة، محمد رفعت",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/026.mp3",
    "bytes": 407680,
    "phraseStarts": []
  },
  {
    "id": "v27",
    "name": "القاهرة، محمد علي البنا",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/027.mp3",
    "bytes": 332888,
    "phraseStarts": []
  },
  {
    "id": "v28",
    "name": "القاهرة، محمود خليل الحصري",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/028.mp3",
    "bytes": 256128,
    "phraseStarts": []
  },
  {
    "id": "v29",
    "name": "جزر المالديف",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/029.mp3",
    "bytes": 372864,
    "phraseStarts": []
  },
  {
    "id": "v30",
    "name": "ماليزيا",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/030.mp3",
    "bytes": 397440,
    "phraseStarts": []
  },
  {
    "id": "v31",
    "name": "مسقط، عُمان",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/031.mp3",
    "bytes": 305280,
    "phraseStarts": [
      0.0,
      13.9,
      27.4,
      38.3,
      55.2,
      68.7,
      85.4,
      94.0,
      105.6,
      113.7,
      125.2,
      137.1
    ]
  },
  {
    "id": "v32",
    "name": "لبنان، السيد متولي العال",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/032.mp3",
    "bytes": 340096,
    "phraseStarts": []
  },
  {
    "id": "v33",
    "name": "لبنان، عبد الرزاق صالح",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/033.mp3",
    "bytes": 499840,
    "phraseStarts": []
  },
  {
    "id": "v35",
    "name": "تونس",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/035.mp3",
    "bytes": 288896,
    "phraseStarts": [
      8.9,
      19.0,
      31.0,
      45.6,
      55.1,
      69.2,
      82.5,
      98.6,
      112.8,
      125.5,
      133.7,
      143.9
    ]
  },
  {
    "id": "v36",
    "name": "الهند",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/036.mp3",
    "bytes": 217216,
    "phraseStarts": []
  },
  {
    "id": "v37",
    "name": "إندونيسيا",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/037.mp3",
    "bytes": 395392,
    "phraseStarts": []
  },
  {
    "id": "v38",
    "name": "باكستان",
    "url": "https://archive.org/download/Athan_Mawsoa_mp3/038.mp3",
    "bytes": 366720,
    "phraseStarts": [
      0.0,
      11.9,
      28.5,
      47.4,
      63.5,
      79.3,
      97.0,
      110.0,
      129.2,
      141.4,
      159.1,
      169.4
    ]
  }
];
