(* =====================================================================
   AutoLine 360 - OLF-4 - FB_IndexServo
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: cycle step INDEX and jog INDEX in controller.ts

   One index = four 90 mm pitches. The drive runs its own motion profile;
   the PLC only gives the start command and supervises "in position".
   Done needs the in-position signal to have dropped (move seen) and
   returned, so a stuck sensor cannot fake a completed move.
   ===================================================================== *)
FUNCTION_BLOCK FB_IndexServo
VAR_INPUT
    xRequest     : BOOL;    (* level: TRUE while the caller wants one index *)
    xInPosition  : BOOL;
END_VAR
VAR_OUTPUT
    xCmdStart    : BOOL;
    xDone        : BOOL;    (* one-scan pulse *)
    xTimeout     : BOOL;    (* one-scan pulse: raise ALM-004 *)
END_VAR
VAR
    xBusy        : BOOL;
    xSawMoving   : BOOL;
    tStep        : TIME;
END_VAR

xDone := FALSE;
xTimeout := FALSE;

IF NOT xRequest THEN
    xBusy := FALSE;
    xCmdStart := FALSE;
    RETURN;
END_IF;

IF NOT xBusy THEN
    xBusy := TRUE;
    xSawMoving := FALSE;
    tStep := T#0MS;
END_IF;

tStep := tStep + GVL_Config.tScanCycle;
xCmdStart := TRUE;
IF NOT xInPosition THEN
    xSawMoving := TRUE;
END_IF;

IF xSawMoving AND xInPosition THEN
    xCmdStart := FALSE;
    xDone := TRUE;
    xBusy := FALSE;
ELSIF tStep >= GVL_Config.tIndexTimeout THEN
    xTimeout := TRUE;     (* output stays on until the abort removes xRequest *)
END_IF;
END_FUNCTION_BLOCK
