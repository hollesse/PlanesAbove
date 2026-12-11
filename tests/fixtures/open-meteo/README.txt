current-frankfurt.json: echte Antwort von Open-Meteo vom 2026-12-11
  GET https://api.open-meteo.com/v1/forecast?latitude=50.05&longitude=8.57&current=weather_code,cloud_cover,visibility&timezone=GMT
  (keyless, CC BY 4.0, Weather data by Open-Meteo.com)
error-400.json: echte Fehlerantwort (HTTP 400) bei latitude=999.
