(* =====================================================================
   AutoLine 360 - OLF-4 - product tracking data
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.register / pendingReject / pendingOutfeed

   astReg[g, h]: group g (0 = infeed ... 6 = discharge), head h (1..4).
   The register moves one group per index; slot h is always served by
   nozzle, spindle, load cell and pusher h.
   ===================================================================== *)
{attribute 'qualified_only'}
VAR_GLOBAL
    astReg          : ARRAY[0..6, 1..4] OF ST_BottleRecord;
    udiNextBottleId : UDINT := 1;
END_VAR
