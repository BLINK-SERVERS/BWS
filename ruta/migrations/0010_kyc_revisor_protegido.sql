-- Una decisión necesita conservar la identidad de quien revisó.
alter table ruta.kyc_solicitudes
  drop constraint kyc_solicitudes_revisor_id_fkey,
  add constraint kyc_solicitudes_revisor_id_fkey
  foreign key (revisor_id) references ruta.usuarios(id) on delete restrict;
