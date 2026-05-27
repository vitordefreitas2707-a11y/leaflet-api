import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
} from "react-leaflet";

function Mapa() {
  const [markers, setMarkers] = useState([]);
  const [lat, setLat] = useState("");
  const [long, setLong] = useState("");
  const [desc, setDesc] = useState("");
  const [address, setAddress] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  const skipNextFetchRef = useRef(false);

  // =========================
  // CARREGA MARCADORES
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
  // AUTOCOMPLETE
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
          setSuggestions([]);
          return;
        }

        const data = await response.json();

        setSuggestions(
          Array.isArray(data.predictions) ? data.predictions : []
        );
      } catch (err) {
        if (err.name === "AbortError") return;

        if(res.status === 401 || res.status === 403){
          alert("Chave de api provavelmente invalida")
        }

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

  // =========================
  // SELECIONAR SUGESTÃO
  // =========================
  const selecionarSugestao = (sugestao) => {
    skipNextFetchRef.current = true;

    setAddress(sugestao.description);
    setLat(sugestao.latitude);
    setLong(sugestao.longitude);

    setSuggestions([]);
  };

  // =========================
  // ADICIONAR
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
        center={[-23.55, -46.63]}
        zoom={10}
        style={{ height: "60vh", width: "100%" }}
      >
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />

        {/* MARCADORES */}
        {Array.isArray(markers) &&
          markers.map((m) => (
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

        {/* LINHA */}
        {Array.isArray(markers) && markers.length > 1 && (
          <Polyline
            positions={markers.map((m) => [
              Number(m.latitude), Number(m.longitude)])}/>
        )}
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
                {sugestao.latitude != null &&
                sugestao.longitude != null
                  ? ` (${sugestao.latitude}, ${sugestao.longitude})`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      )}

      <br />

      <p>Descrição</p>

      <input
        type="text"
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
      />

      <br />

      <button onClick={adicionarMarcador}>
        Adicionar Marcador
      </button>
    </div>
  );
}

export default Mapa;  