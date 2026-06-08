import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import {MapContainer, Marker, Polyline, Popup, TileLayer, useMap} from "react-leaflet";
import polyline from "@mapbox/polyline";

function Mapa() {
  const [markers, setMarkers] = useState([]);
  const [lat, setLat] = useState("");
  const [long, setLong] = useState("");
  const [desc, setDesc] = useState("");
  const [address, setAddress] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false)
  const skipNextFetchRef = useRef(false);
  const [routePositions, setRoutePositions] = useState([]);
  const [generatingRoute, setGeneratingRoute] = useState(false);
  const [userLocation, setUserLocation] = useState(null);

// ========================================
// PEGAR A LOCALIZAÇÃO DO USUARIO
// ========================================

useEffect(() => {
  const watchId = navigator.geolocation.watchPosition(
    (position) => {
      setUserLocation({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
      });
    },
    (error) => {
      console.error("Erro:", error);
    },
    {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 5000,
    }
  );

  return () => {
    navigator.geolocation.clearWatch(watchId);
  };
}, []);


// ========================================
// AJUSTA O MAPA PARA MOSTRAR A LOCALIZAÇÃO DO USUARIO
// ========================================
function FitBounds({ userLocation }) {
  const map = useMap();

  useEffect(() => {
    if (!userLocation) return;

    map.setView(
      [
        userLocation.latitude,
        userLocation.longitude,
      ],
      map.getZoom(),
      {
        animate: true,
      }
    );
  }, [userLocation, map]);

  return null;
}
  // =========================
  // CARREGA MARCADORES DO BANCO DE DADOS
  // =========================
  useEffect(() => {
    fetch("http://localhost:3001/bd/marcadores")
      .then((res) => res.json())
      .then((data) => {
        console.log("Dados recebidos:", data);

        // garante que sempre será array
        setMarkers(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        console.error("Erro ao carregar marcadores:", err);

        // evita quebrar o map
        setMarkers([]);
      });
  }, []);

  // =========================
  // "PREPARAR" AUTOCOMPLETE
  // =========================
  useEffect(() => {
    const termo = address.trim();

    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    if (termo.length < 3) {
      setSuggestions([]);
      setLoadingSuggestions(false);
      return;
    }

    const abortController = new AbortController();

    const timeoutId = window.setTimeout(async () => {
      setLoadingSuggestions(true);

      try {
        const response = await fetch(
          `http://localhost:3001/api/google/maps/autocomplete?input=${encodeURIComponent(
            termo
          )}`,
          { signal: abortController.signal }
        );

        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            alert("Chave de API provavelmente inválida");
          } else {
            console.error("Autocomplete HTTP error", response.status, response.statusText);
          }
          setSuggestions([]);
          return;
        }

        const data = await response.json();

        setSuggestions(Array.isArray(data.predictions) ? data.predictions : []);
      } catch (err) {
        if (err.name === "AbortError") return;

        console.error("Erro ao buscar autocomplete:", err);
        setSuggestions([]);
      } finally {
        setLoadingSuggestions(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timeoutId);
      abortController.abort();
    };
  }, [address]);

  // =========================
  // DELETAR
  // =========================
  const deletarMarcador = async (id) => {
    try {
      const response = await fetch(
        `http://localhost:3001/bd/marcadores/${id}`,
        {
          method: "DELETE",
        }
      );

      if (!response.ok) {
        const mensagem = await response.text();

        alert(mensagem || "Não foi possível deletar");
        return;
      }

      setMarkers((estadoAnterior) =>
        estadoAnterior.filter(
          (marcador) => Number(marcador.id) !== Number(id)
        )
      );
    } catch (err) {
      console.error(err);
      alert("Erro ao deletar marcador");
    }
  };


  // ========================================
  // GERAR ROTA OTIMIZADA
  // ========================================
  const gerarRota = async () => {
    if (generatingRoute) return;
    setGeneratingRoute(true);
    setRoutePositions([]);

    try {
      if (
        !Array.isArray(markers) ||
        markers.length < 2
      ) {
        alert(
          "Adicione pelo menos 2 marcadores"
        );

        return;
      }

      const pontos = markers.map((m) => ({
        lat: Number(m.latitude),

        lng: Number(m.longitude),
      }));

      const response = await fetch(
        "http://localhost:3001/api/google/maps/MapsDirectionsGetRoute",
        {
          method: "POST",

          headers: {
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            markers: pontos,
          }),
        }
      );

      const data = await response.json();

      console.log(data);

      if (!data.success) {
        alert(
          data.error ||
            "Erro ao gerar rota"
        );

        return;
      }

      // PEGA POLYLINE: monta a linha usando os polylines de cada step (segue as ruas)
      const route = data.bestRoute.route;
      let positions = [];

      if (route?.legs && Array.isArray(route.legs) && route.legs.length > 0) {
        for (const leg of route.legs) {
          if (!Array.isArray(leg.steps)) continue;
          for (const step of leg.steps) {
            const encodedStep = step?.polyline?.points;
            if (!encodedStep) continue;
            const decodedStep = polyline.decode(encodedStep);
            for (const p of decodedStep) positions.push([p[0], p[1]]);
          }
        }
      }

      // fallback para overview_polyline caso não haja steps
      if (positions.length === 0 && route?.overview_polyline?.points) {
        const decoded = polyline.decode(route.overview_polyline.points);
        positions = decoded.map((point) => [point[0], point[1]]);
      }

      // filtra pontos inválidos e remove consecutivos idênticos para evitar que o Leaflet quebre a linha
      const dedupePositions = (pts) => {
        const out = [];
        let last = null;
        for (const p of pts) {
          if (!Array.isArray(p) || p.length < 2) continue;
          const lat = Number(p[0]);
          const lng = Number(p[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          if (last && Math.abs(last[0] - lat) < 1e-7 && Math.abs(last[1] - lng) < 1e-7) continue;
          out.push([lat, lng]);
          last = [lat, lng];
        }
        return out;
      };

      positions = dedupePositions(positions);

      setRoutePositions(positions);
    } catch (err) {
      console.error(err);
      alert("Erro ao gerar rota");
    } finally {
      setGeneratingRoute(false);
    }
  };

  // =========================
  // ADICIONAR OS VALORES AO SELECIONAR SUGESTÃO
  // =========================
  const selecionarSugestao = (sugestao) => {
    skipNextFetchRef.current = true;

    setAddress(sugestao.description);
    setLat(sugestao.latitude);
    setLong(sugestao.longitude);

    setSuggestions([]);
  };

  // =========================
  // ADICIONAR MARCADOR AO CLICAR NO BOTÃO
  // =========================
  const adicionarMarcador = async () => {
    if (!address.trim()) {
      alert("Informe um endereço");
      return;
    }

    if (
      !lat ||
      !long ||
      Number.isNaN(Number(lat)) ||
      Number.isNaN(Number(long))
    ) {
      alert("Selecione uma sugestão válida");
      return;
    }

    const novoMarcador = {
      endereco: address,
      descricao: desc,
      latitude: parseFloat(lat),
      longitude: parseFloat(long),
    };

    try {
      const response = await fetch(
        "http://localhost:3001/bd/marcadores",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(novoMarcador),
        }
      );

      if (!response.ok) {
        throw new Error("Erro ao salvar");
      }

      const novo = await response.json();

      // garante array
      setMarkers((prev) =>
        Array.isArray(prev) ? [...prev, novo] : [novo]
      );
    } catch (err) {
      console.error(err);

      alert("Banco offline, salvando localmente");

      const localMarker = {
        id: Date.now(),
        ...novoMarcador,
      };

      setMarkers((prev) =>
        Array.isArray(prev)
          ? [...prev, localMarker]
          : [localMarker]
      );

      return;
    }

    // limpa campos
    setLat("");
    setLong("");
    setAddress("");
    setDesc("");
    setSuggestions([]);
    setLoadingSuggestions(false);
  };

  return (
    <div>
      <MapContainer
        center={userLocation ? [userLocation.latitude, userLocation.longitude,]: [-23.55, -46.63]}
        zoom={10}
        style={{ height: "60vh", width: "100%" }}
      >
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {Array.isArray(markers) && markers.map((m) => (
            <Marker
              key={m.id}
              position={[Number(m.latitude), Number(m.longitude),]}>
              <Popup>
                <strong>{m.endereco}</strong>
                <br />
                {m.descricao}
                <br />
                <button onClick={() => deletarMarcador(m.id)}>
                  Deletar
                </button>
              </Popup>
            </Marker>
          ))}
          {userLocation && (
            <Marker
              position={[
                userLocation.latitude,
                userLocation.longitude,
              ]}
            >
              <Popup>
                <strong>Sua localização</strong>
              </Popup>
            </Marker>
          )}

          <FitBounds userLocation={userLocation}/>
         <Polyline positions={routePositions} color="blue" />
      
      </MapContainer>

      <p>Endereço</p>

      <input
        type="text"
        value={address}
        id="endereco"
        onChange={(e) => {
          skipNextFetchRef.current = false;

          setAddress(e.target.value);

          setLat("");
          setLong("");
        }}
        placeholder="Digite o endereço"
      />

      {loadingSuggestions && <p>Buscando sugestões...</p>}

      {suggestions.length > 0 && (
        <ul>
          {suggestions.map((sugestao) => (
            <li key={sugestao.place_id}>
              <button
                type="button"
                onClick={() => selecionarSugestao(sugestao)}
              >
                {sugestao.description}
              </button>

              <span>
                {sugestao.latitude != null && sugestao.longitude != null ? ` (${sugestao.latitude}, ${sugestao.longitude})`: ""}
              </span>
            </li>
          ))}
        </ul>
      )}

      <br />

      <p>Descrição</p>

      <input
        type="text" value={desc} onChange={(e) => setDesc(e.target.value)}
      />

      <br />

      <button onClick={adicionarMarcador}>
        Adicionar Marcador
      </button>

      <button onClick={gerarRota} style={{ marginLeft: "10px" }} disabled={generatingRoute}>
        {generatingRoute ? "Gerando rota..." : "Gerar Rota Otimizada"}
      </button>
    </div>
  );
}

export default Mapa;  