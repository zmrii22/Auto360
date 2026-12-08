(* =====================================================================
   AutoLine 360 - GVL_HMI  (HMI command and status tags, spec 8.1)
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.applyCommand / HmiTags.

   Pulse tags are written TRUE by the HMI and cleared by PRG_Main after one
   scan, so a held touchscreen button can never produce repeated STARTs.
   Acknowledge and Reset are separate commands.
   ===================================================================== *)

{attribute 'qualified_only'}
VAR_GLOBAL
    (* ---- Commands (HMI -> PLC) ---- *)
    HMI_AutoModeRequest     : BOOL;
    HMI_ManualModeRequest   : BOOL;
    HMI_StartPulse          : BOOL;
    HMI_StopPulse           : BOOL;
    HMI_ResetPulse          : BOOL;
    HMI_AcknowledgeAlarm    : BOOL;     (* acknowledge all *)
    HMI_ManualJogDivA       : BOOL;
    HMI_ManualJogDivB       : BOOL;
    HMI_ManualJogConveyor   : BOOL;     (* jog for tJogConveyorMax at most *)
    HMI_ResetCounters       : BOOL;

    (* Parameter requests: applied only when HMI_ApplySettings pulses and in range. *)
    HMI_SpeedSetpoint       : REAL := 0.45;
    HMI_TargetCount         : UDINT;
    HMI_FeedIntervalMs      : UINT := 1800;
    HMI_LaneCapacityA       : UINT := 60;
    HMI_LaneCapacityB       : UINT := 60;
    HMI_LaneFullRulePause   : BOOL;
    HMI_ApplySettings       : BOOL;

    (* Link supervision: HMI/bridge increments this at least every 500 ms. *)
    HMI_HeartbeatCounter    : UDINT;

    (* ---- Status (PLC -> HMI) ---- *)
    HMI_State               : E_MachineState;
    HMI_Mode                : E_MachineMode;
    HMI_PermissivesOK       : BOOL;
    HMI_FirstFault          : E_AlarmCode;
    HMI_AlarmPresent        : ARRAY[1..14] OF BOOL;
    HMI_AlarmUnacked        : ARRAY[1..14] OF BOOL;
    HMI_CountA              : UDINT;
    HMI_CountB              : UDINT;
    HMI_CountReject         : UDINT;
    HMI_CountEntered        : UDINT;
    HMI_CountRerouted       : UDINT;
    HMI_SlotsInFlight       : USINT;
    HMI_LastCommandRejected : BOOL;     (* pulse; reason via HMI_RejectCode *)
    HMI_RejectCode          : UINT;     (* 0 none, 1 not IDLE, 2 not AUTO, 3 permissives, 4 reset blocked, 5 range *)
END_VAR
