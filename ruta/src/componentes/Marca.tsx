interface MarcaProps {
  compacta?: boolean;
}

export function Marca({ compacta = false }: MarcaProps) {
  return (
    <a className={`marca ${compacta ? "marca--compacta" : ""}`} href="#/" aria-label="Car Market, ir al inicio">
      <img className="marca__imagen marca__imagen--clara" src={`${import.meta.env.BASE_URL}logo-claro.svg?v=20261202`} width="1125" height="325" alt="" />
      <img className="marca__imagen marca__imagen--oscura" src={`${import.meta.env.BASE_URL}logo-oscuro.svg?v=20261202`} width="1125" height="325" alt="" />
    </a>
  );
}
