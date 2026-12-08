(* =====================================================================
   AutoLine 360 - OLF-4 - FB_FillStation
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.runFill() in controller.ts

   Bottom-up filling: the nozzle beam dives, each selected servo pump
   doses its volume setpoint, the beam rises.
   No bottle, no fill: axSelect[h] is TRUE only for an occupied slot that
   is not rejected (PRG_Main builds it from the shift register).
   ===================================================================== *)
FUNCTION_BLOCK FB_FillStation
VAR_INPUT
    xStart       : BOOL;                     (* pulse when the WORK step begins *)
    xAbort       : BOOL;                     (* force IDLE, outputs off *)
    axSelect     : ARRAY[1..4] OF BOOL;
    arVolumeMl   : ARRAY[1..4] OF REAL;      (* recipe x trim x nozzle correction *)
    xBeamUp      : BOOL;
    xBeamDown    : BOOL;
    axPumpBusy   : ARRAY[1..4] OF BOOL;
END_VAR
VAR_OUTPUT
    ePhase       : E_StationPhase := E_StationPhase.IDLE;
    xDive        : BOOL;
    axDose       : ARRAY[1..4] OF BOOL;
    arVolumeOut  : ARRAY[1..4] OF REAL;
    xDoseStarted : BOOL;                     (* pulse: PRG_Main marks records as filled *)
    usiSkipped   : USINT;                    (* doses skipped this cycle (no bottle / rejected) *)
    xBeamTimeout : BOOL;                     (* pulse: raise ALM-006 *)
    xDoseTimeout : BOOL;                     (* pulse: raise ALM-021 *)
END_VAR
VAR
    h            : INT;
    tStep        : TIME;
    tDoseLimit   : TIME;
    rMaxVol      : REAL;
    xAny         : BOOL;
    xBusy        : BOOL;
END_VAR

xDoseStarted := FALSE;
xBeamTimeout := FALSE;
xDoseTimeout := FALSE;
FOR h := 1 TO 4 DO axDose[h] := FALSE; END_FOR;
xDive := FALSE;

IF xAbort THEN
    ePhase := E_StationPhase.IDLE;
    RETURN;
END_IF;

tStep := tStep + GVL_Config.tScanCycle;

IF xStart THEN
    usiSkipped := 0;
    xAny := FALSE;
    FOR h := 1 TO 4 DO
        IF axSelect[h] THEN xAny := TRUE; ELSE usiSkipped := usiSkipped + 1; END_IF;
    END_FOR;
    IF xAny THEN
        ePhase := E_StationPhase.DOWN;
    ELSE
        ePhase := E_StationPhase.DONE;
    END_IF;
    tStep := T#0MS;
END_IF;

CASE ePhase OF
    E_StationPhase.DOWN:                          (* DIVE *)
        xDive := TRUE;
        IF xBeamDown THEN
            rMaxVol := 0.0;
            FOR h := 1 TO 4 DO
                IF axSelect[h] THEN
                    arVolumeOut[h] := arVolumeMl[h];
                    rMaxVol := MAX(rMaxVol, arVolumeMl[h]);
                END_IF;
            END_FOR;
            tDoseLimit := REAL_TO_TIME(rMaxVol / GVL_Config.rPumpNominalFlow * 1000.0) + GVL_Config.tDoseTimeoutMargin;
            xDoseStarted := TRUE;
            ePhase := E_StationPhase.ACT;
            tStep := T#0MS;
        ELSIF tStep >= GVL_Config.tNozzleTimeout THEN
            xBeamTimeout := TRUE;
        END_IF;

    E_StationPhase.ACT:                           (* DOSE *)
        xDive := TRUE;
        xBusy := FALSE;
        FOR h := 1 TO 4 DO
            IF axSelect[h] THEN
                axDose[h] := TRUE;
                IF axPumpBusy[h] THEN xBusy := TRUE; END_IF;
            END_IF;
        END_FOR;
        IF tStep >= GVL_Config.tDoseMinBusy AND NOT xBusy THEN
            FOR h := 1 TO 4 DO axDose[h] := FALSE; END_FOR;
            ePhase := E_StationPhase.UP;
            tStep := T#0MS;
        ELSIF tStep >= tDoseLimit THEN
            xDoseTimeout := TRUE;
        END_IF;

    E_StationPhase.UP:
        xDive := FALSE;
        IF xBeamUp THEN
            ePhase := E_StationPhase.DONE;
        ELSIF tStep >= GVL_Config.tNozzleTimeout THEN
            xBeamTimeout := TRUE;
        END_IF;
ELSE
    ; (* IDLE, DONE *)
END_CASE;
END_FUNCTION_BLOCK
