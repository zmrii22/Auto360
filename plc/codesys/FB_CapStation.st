(* =====================================================================
   AutoLine 360 - OLF-4 - FB_CapStation
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.runCap() in controller.ts

   Head lowers, the four spindles screw the caps on, final torque is
   sampled once at the end of the spin, head rises. Torque outside the
   recipe window marks the bottle CAP_TORQUE in PRG_Main.
   ===================================================================== *)
FUNCTION_BLOCK FB_CapStation
VAR_INPUT
    xStart        : BOOL;     (* pulse when the WORK step begins *)
    xAbort        : BOOL;
    xAnyBottle    : BOOL;     (* at least one occupied slot in the cap group *)
    xHeadUp       : BOOL;
    xHeadDown     : BOOL;
END_VAR
VAR_OUTPUT
    ePhase        : E_StationPhase := E_StationPhase.IDLE;
    xCmdDown      : BOOL;
    xCmdSpin      : BOOL;
    xSampleTorque : BOOL;     (* pulse: PRG_Main reads AI_CapTorque_1..4 now *)
    xTimeout      : BOOL;     (* pulse: raise ALM-007 *)
END_VAR
VAR
    tStep         : TIME;
END_VAR

xSampleTorque := FALSE;
xTimeout := FALSE;
xCmdDown := FALSE;
xCmdSpin := FALSE;

IF xAbort THEN
    ePhase := E_StationPhase.IDLE;
    RETURN;
END_IF;

tStep := tStep + GVL_Config.tScanCycle;

IF xStart THEN
    IF xAnyBottle THEN ePhase := E_StationPhase.DOWN; ELSE ePhase := E_StationPhase.DONE; END_IF;
    tStep := T#0MS;
END_IF;

CASE ePhase OF
    E_StationPhase.DOWN:
        xCmdDown := TRUE;
        IF xHeadDown THEN
            ePhase := E_StationPhase.ACT;
            tStep := T#0MS;
            xCmdSpin := TRUE;
        ELSIF tStep >= GVL_Config.tCapperTimeout THEN
            xTimeout := TRUE;
        END_IF;

    E_StationPhase.ACT:                            (* SPIN *)
        xCmdDown := TRUE;
        xCmdSpin := TRUE;
        IF tStep >= GVL_Config.tCapSample THEN
            xSampleTorque := TRUE;
            xCmdSpin := FALSE;
            ePhase := E_StationPhase.UP;
            tStep := T#0MS;
        END_IF;

    E_StationPhase.UP:
        IF xHeadUp THEN
            ePhase := E_StationPhase.DONE;
        ELSIF tStep >= GVL_Config.tCapperTimeout THEN
            xTimeout := TRUE;
        END_IF;
ELSE
    ;
END_CASE;
END_FUNCTION_BLOCK
