(* =====================================================================
   AutoLine 360 - FB_Counter  (exit-sensor confirmation with de-duplication)
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/controller/src/tracker.ts  class ExitDebounce

   Accepts a rising edge only when tExitLockout has elapsed since the last
   ACCEPTED edge on this sensor. Chatter inside the lock-out is counted in
   udiSuppressed and never produces a second confirmation (FAT-17).
   The production count itself is incremented by FB_ProductTracker only
   when an accepted edge matches a tracked slot (FR-009).
   ===================================================================== *)

FUNCTION_BLOCK FB_Counter
VAR_INPUT
    xSensor       : BOOL;
END_VAR
VAR_OUTPUT
    xAccepted     : BOOL;     (* one-scan pulse: confirmed exit edge *)
    udiSuppressed : UDINT;    (* edges ignored inside the lock-out *)
END_VAR
VAR
    rTrig         : R_TRIG;
    tSinceAccept  : TIME := T#24H;   (* "long ago" at power-up *)
END_VAR

rTrig(CLK := xSensor);

IF tSinceAccept < T#24H THEN
    tSinceAccept := tSinceAccept + GVL_Config.tScanCycle;
END_IF;

xAccepted := FALSE;
IF rTrig.Q THEN
    IF tSinceAccept < GVL_Config.tExitLockout THEN
        udiSuppressed := udiSuppressed + 1;
    ELSE
        xAccepted := TRUE;
        tSinceAccept := T#0MS;
    END_IF;
END_IF;
END_FUNCTION_BLOCK
